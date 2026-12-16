import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { config, root } from '../config.mjs';
import { digest, kinds, storage } from '../storage/database.mjs';
import { validateCovers } from '../storage/covers.mjs';

const dataPaths = new Set(kinds.map(kind => 'data/' + kind + '.json'));
const allowed = path => dataPaths.has(path) || /^data\/covers\/(?:(pop|classical)\/[a-z0-9_-]+|editorial\/[a-f0-9]{64})\.webp$/.test(path);

export function createGit(workspace = root, settings = config, database = storage, checkCovers = validateCovers, runGit = spawnSync) {
  const git = (args, failureOk = false, input) => {
    const result = runGit('git', args, {
      cwd: workspace, encoding: 'utf8', input, timeout: 45000, maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }, windowsHide: true
    });
    if (result.error) throw new Error('Git 无法运行: ' + result.error.message);
    if (result.status !== 0 && !failureOk) throw new Error('Git ' + args[0] + ' 失败: ' + result.stderr.trim());
    return result.status === 0 ? result.stdout : null;
  };
  const rev = ref => git(['rev-parse', '--verify', ref], true)?.trim() ?? null;
  const names = args => git(args).split('\0').filter(Boolean);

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
    const candidate = entries.filter(entry => allowed(entry.path));
    const pending = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']
      .some(path => existsSync(resolve(workspace, git(['rev-parse', '--git-path', path]).trim())));
    const revision = digest([head, candidate.map(({ path, status }) => [
      path, status, existsSync(join(workspace, path)) ? digest(readFileSync(join(workspace, path)).toString('base64')) : null
    ])]);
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
      const paths = candidate.map(entry => entry.path);
      const changes = paths.length ? git(['diff', '--no-ext-diff', '--no-textconv', '--no-color', 'HEAD', '--', ...paths]) : '';
      const added = candidate.filter(({ status, path }) => status === '??' && dataPaths.has(path))
        .map(({ path }) => ({ path, content: readFileSync(join(workspace, path), 'utf8') }));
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
        if (current.entries.some(entry => entry.status[0] !== ' ' && entry.status !== '??')) {
          throw new Error('Git 暂存区已有内容，请保留并处理它们后重试');
        }
        const { name, repository } = remote();
        const upstream = fetchMain(name);
        if (reviewedUpstream !== undefined && upstream !== reviewedUpstream) throw new Error('遠端 main 已變更，請重新核對發布內容');
        const difference = compare(current.head, upstream);
        if (!difference || difference.behind) throw new Error('远程 main 有新提交或尚未初始化，发布已停止');
        for (const commit of names(['log', '-z', '--format=%H', upstream + '..HEAD'])) {
          if (names(['diff-tree', '-m', '--no-commit-id', '-r', '-z', '--name-only', commit.trim()]).some(path => !allowed(path))) {
            throw new Error('本地有包含其他文件的未推送提交，请先通过初始化流程核对并发布该提交');
          }
        }
        checkCovers(snapshot);
        if (state().revision !== revision) throw new Error('待发布文件已改变，请重新核对变更');
        const paths = current.candidate.map(entry => entry.path);
        if (!paths.length && !difference.ahead) return { message: '没有待发布的数据' };
        if (paths.length) {
          const pathspec = paths.join('\0') + '\0';
          const fromInput = ['--pathspec-from-file=-', '--pathspec-file-nul'];
          git(['add', '--all', ...fromInput], false, pathspec);
          try {
            const staged = names(['diff', '--cached', '--name-only', '--no-renames', '-z']);
            if (staged.some(path => !paths.includes(path))) throw new Error('暂存区在发布期间发生变化');
            git(['commit', '-m', 'Update public music library', '--only', ...fromInput], false, pathspec);
          } catch (error) {
            git(['restore', '--staged', ...fromInput], false, pathspec);
            throw error;
          }
        }
        git(['push', name, 'HEAD:refs/heads/main']);
        return { message: '已推送到 GitHub，工作流状态请在 Actions 中查看', commit: rev('HEAD'),
          actions: 'https://github.com/' + repository + '/actions/workflows/pages.yml' };
      });
    }
  };
}

export const git = createGit();
