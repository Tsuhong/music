import { spawnSync } from 'node:child_process';
import { isUtf8 } from 'node:buffer';
import { copyFileSync, existsSync, lstatSync, readFileSync, readlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { config, root } from '../config.mjs';
import { digest, storage, uid } from '../storage/database.mjs';
import { validateCovers } from '../storage/covers.mjs';
import { readGenreTaxonomy } from '../storage/genre-taxonomy.mjs';

const dataDirectory = 'data/';
const inData = path => path.startsWith(dataDirectory);

export function createGit(workspace = root, settings = config, database = storage, checkCovers = validateCovers, runGit = spawnSync) {
  const git = (args, failureOk = false, index) => {
    const result = runGit('git', args, {
      cwd: workspace, encoding: 'utf8', timeout: 45000, maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', ...(index && { GIT_INDEX_FILE: index }) },
      windowsHide: true
    });
    if (result.error) throw new Error('Git 无法运行: ' + result.error.message);
    if (result.status !== 0 && !failureOk) throw new Error('Git ' + args[0] + ' 失败: ' + result.stderr.trim());
    return result.status === 0 ? result.stdout : null;
  };
  const rev = ref => git(['rev-parse', '--verify', ref], true)?.trim() ?? null;
  const names = (args, index) => git(args, false, index).split('\0').filter(Boolean);

  function workingFile(path, status) {
    if (status[1] === 'D') return {};
    const file = join(workspace, path);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) return { mode: stat.mode, bytes: readlinkSync(file, { encoding: 'buffer' }) };
    if (stat?.isFile()) return { mode: stat.mode, bytes: readFileSync(file) };
    return {};
  }

  function remote() {
    const { githubUser, remote: name } = settings;
    if (!/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(githubUser ?? '') ||
        !/^[\w.-]+$/.test(name ?? '') || name.startsWith('-')) {
      throw new Error('请先在 config/music.json 配置 GitHub 用户名和远程名称');
    }
    const repositoryName = settings.githubRepository ?? `${githubUser}.github.io`;
    const repository = `${githubUser}/${repositoryName}`.toLowerCase();
    const valid = value => {
      const url = value.trim().toLowerCase().replace(/\.git$/, '');
      return ['https://github.com/', 'git@github.com:', 'ssh://git@github.com/'].some(prefix => url === prefix + repository);
    };
    const fetch = git(['remote', 'get-url', '--all', name], true)?.trim().split(/\r?\n/);
    const push = git(['remote', 'get-url', '--push', '--all', name], true)?.trim().split(/\r?\n/);
    if (fetch?.length !== 1 || push?.length !== 1 || !valid(fetch[0]) || !valid(push[0])) {
      throw new Error('远程必须指向配置的 GitHub 个人站仓库。见 README 初始化说明。');
    }
    return { name, repository };
  }

  function state() {
    const head = rev('HEAD');
    const branch = git(['branch', '--show-current']).trim();
    const entries = names(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames'])
      .map(line => ({ status: line.slice(0, 2), path: line.slice(3) }));
    const candidate = entries.filter(entry => inData(entry.path));
    const pending = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']
      .some(path => existsSync(resolve(workspace, git(['rev-parse', '--git-path', path]).trim())));
    const revision = digest([head, candidate.map(({ path, status }) => {
      const { mode, bytes } = workingFile(path, status);
      return [path, status, mode, bytes ? digest(bytes.toString('base64')) : null];
    })]);
    return { head, branch, entries, candidate, pending, revision };
  }

  function compare(head, upstream) {
    if (!head || !upstream) return null;
    const [ahead, behind] = git(['rev-list', '--left-right', '--count', head + '...' + upstream]).trim().split(/\s+/).map(Number);
    return { ahead, behind };
  }

  function requireMain(current) {
    if (current.branch !== 'main' || !current.head || current.pending || current.entries.some(entry => /U|^(AA|DD)$/.test(entry.status))) {
      throw new Error('请在 main 分支完成现有 Git 操作并解决冲突后重试');
    }
  }

  function fetchMain(name) {
    git(['fetch', '--no-tags', name, 'refs/heads/main']);
    return rev('FETCH_HEAD');
  }

  function pendingCommits(head, upstream, remoteStatus) {
    return remoteStatus?.ahead ? git(['log', '--oneline', upstream + '..' + head]).trim().split(/\r?\n/) : [];
  }

  function requireDataCommit(commit) {
    const paths = names(['diff-tree', '-m', '--no-commit-id', '--no-renames', '-r', '-z', '--name-only', commit]);
    if (paths.some(path => !inData(path))) {
      throw new Error('本機有包含 data/ 以外檔案的未推送提交，請先核對並以 git push 發布這些提交');
    }
  }

  function commitData(current) {
    // Keep the user's index intact until the data commit succeeds.
    const index = join(tmpdir(), 'music-publish-' + uid());
    const indexFile = resolve(workspace, git(['rev-parse', '--git-path', 'index']).trim());
    const withIndex = args => git(args, false, index);
    try {
      if (existsSync(indexFile)) copyFileSync(indexFile, index);
      else withIndex(['read-tree', current.head]);
      withIndex(['reset', '--quiet', current.head, '--', ':(top,exclude)' + dataDirectory]);
      withIndex(['add', '--all', '--', dataDirectory]);
      const paths = names(['diff', '--cached', '--name-only', '--no-renames', '-z', current.head], index);
      if (!paths.length) return current.head;
      const reviewedPaths = new Set(current.candidate.map(({ path }) => path));
      if (paths.some(path => !reviewedPaths.has(path)) || state().revision !== current.revision) {
        throw new Error('待发布文件已改变，请重新核对变更');
      }
      withIndex(['commit', '-m', 'Update public music library']);
      const commit = rev('HEAD');
      if (!commit || rev(commit + '^') !== current.head) throw new Error('本機分支已變更，請重新核對發布內容');
      requireDataCommit(commit);
      git(['reset', '--quiet', commit, '--', dataDirectory]);
      return commit;
    } finally {
      rmSync(index, { force: true });
    }
  }

  return {
    status() {
      const current = state();
      try {
        const { name, repository } = remote();
        const upstream = rev('refs/remotes/' + name + '/main');
        const remoteStatus = compare(current.head, upstream);
        return { ...current, repository, remote: remoteStatus, pendingCommits: pendingCommits(current.head, upstream, remoteStatus) };
      } catch (error) {
        return { ...current, configuration: error.message };
      }
    },
    diff() {
      const { candidate } = state();
      const changes = candidate.length ? git(['diff', '--no-ext-diff', '--no-textconv', '--no-color', 'HEAD', '--', dataDirectory]) : '';
      const added = candidate.filter(({ status }) => status === '??').flatMap(({ path, status }) => {
        const { bytes } = workingFile(path, status);
        return bytes && !bytes.includes(0) && isUtf8(bytes) ? [{ path, content: bytes.toString('utf8') }] : [];
      });
      return { candidate, changes, added };
    },
    publicationPreview() {
      const current = state();
      requireMain(current);
      const { name, repository } = remote();
      const upstream = fetchMain(name);
      const difference = compare(current.head, upstream);
      if (!difference || difference.behind) throw new Error('遠端 main 有新提交或尚未初始化，請先同步');
      return { ...current, repository, upstream, remote: difference, pendingCommits: pendingCommits(current.head, upstream, difference) };
    },
    sync() {
      return database.withSnapshot(() => {
        const current = state();
        requireMain(current);
        const { name } = remote();
        const upstream = fetchMain(name);
        const difference = compare(current.head, upstream);
        if (!difference) throw new Error('远程 main 不存在');
        if (!difference.behind) return { ...difference, message: difference.ahead ? '本地有待推送提交' : '已同步' };
        if (difference.ahead) throw new Error('本地和远程已有不同提交，双方内容已保留');
        if (current.entries.length) throw new Error('远程有新提交，本地存在未保存到 Git 的修改。已保留本地修改。');
        git(['merge', '--ff-only', upstream]);
        return { ahead: 0, behind: 0, message: '已快进同步' };
      });
    },
    publish(revision, reviewedUpstream) {
      return database.withSnapshot(snapshot => {
        const current = state();
        requireMain(current);
        if (revision !== current.revision) throw new Error('待发布文件已改变，请重新核对变更');
        const { name, repository } = remote();
        const upstream = fetchMain(name);
        if (reviewedUpstream !== undefined && upstream !== reviewedUpstream) throw new Error('遠端 main 已變更，請重新核對發布內容');
        const difference = compare(current.head, upstream);
        if (!difference || difference.behind) throw new Error('远程 main 有新提交或尚未初始化，发布已停止');
        for (const commit of names(['log', '-z', '--format=%H', upstream + '..' + current.head])) requireDataCommit(commit);
        checkCovers(snapshot);
        readGenreTaxonomy(workspace);
        if (state().revision !== revision) throw new Error('待发布文件已改变，请重新核对变更');
        const commit = current.candidate.length ? commitData(current) : current.head;
        if (commit === upstream) return { message: '没有待发布的数据' };
        git(['push', name, commit + ':refs/heads/main']);
        return { message: '已推送到 GitHub，工作流状态请在 Actions 中查看', commit,
          actions: 'https://github.com/' + repository + '/actions/workflows/pages.yml' };
      });
    }
  };
}

export const git = createGit();
