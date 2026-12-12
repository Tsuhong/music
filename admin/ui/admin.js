import { display, element, editForm, labels, option } from './forms.js';
import { contentManager } from './editorial.js';

const $ = id => document.getElementById(id);
let state;
let selected;
let publishRevision;

async function api(action, body) {
  const response = await fetch('/api/' + action, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function status(message, error = false) {
  $('status').textContent = message;
  $('status').dataset.error = String(error);
}

function act(handler) {
  return async event => {
    event.preventDefault();
    const button = event.submitter ?? (event.currentTarget instanceof HTMLButtonElement ? event.currentTarget : null);
    if (button) button.disabled = true;
    status('正在處理…');
    try {
      const message = await handler(event);
      status(message ?? '操作完成');
    } catch (error) {
      status(error.message, true);
    } finally {
      if (button) button.disabled = button.id === 'push' && !($('public-data').checked && publishRevision);
    }
  };
}

function table() { return $('table').value; }

async function refresh() {
  state = await api('data');
  if (!$('table').options.length) {
    for (const kind of Object.keys(state.fields)) $('table').append(option(kind, labels[kind]));
  }
  renderRows();
}

function renderRows() {
  const kind = table();
  const query = $('search').value.trim().toLowerCase();
  const filter = $('filter').value;
  const moments = kind === 'pop/style-moments';
  const rows = [...state.data[kind]];
  if (moments && filter === 'all') {
    for (const automatic of state.automaticMoments) {
      const index = rows.findIndex(row => row.targetId === automatic.id);
      if (index < 0) rows.push({ ...automatic, targetId: automatic.id, locks: [] });
      else rows[index] = { ...rows[index], title: rows[index].title ?? automatic.title };
    }
  }
  const records = rows.filter(row => {
    const title = display(row, kind, state.data);
    const visible = (title + ' ' + JSON.stringify(row)).toLowerCase().includes(query);
    return visible && (filter === 'all' ||
      filter === 'review' && row.needsReview?.length ||
      filter === 'rated' && row.rating !== null && row.rating !== undefined ||
      filter === 'manual' && row.locks.length);
  }).sort((a, b) => display(a, kind, state.data).localeCompare(display(b, kind, state.data), 'zh'));
  $('records').replaceChildren();
  for (const row of records) {
    const button = element('button', display(row, kind, state.data) + (row.needsReview?.length ? ' · 待補錄' : ''), { type: 'button' });
    button.setAttribute('aria-pressed', String(row.id === selected));
    button.addEventListener('click', () => { selected = row.id; renderRows(); renderEditor(selected); });
    const item = element('li');
    item.append(button);
    $('records').append(item);
  }
  if (!records.length) $('records').append(element('li', '沒有符合條件的記錄。'));
}

function renderEditor(id) {
  const kind = table();
  const record = state.data[kind].find(row => row.id === id);
  const revision = state.revision;
  const automatic = kind === 'pop/style-moments' && state.automaticMoments.find(row => row.id === (record?.targetId ?? id));
  const edit = editForm(kind, record, state, automatic ? { targetId: automatic.id } : undefined);
  $('editor').replaceChildren(element('h2', record?.title ?? automatic?.title ?? (record ? display(record, kind, state.data) : '添加 · ' + labels[kind])));
  if (automatic) $('editor').append(element('p', automatic.startsOn + ' 至 ' + automatic.endsOn +
    ' · 字段留空時沿用自動結果。調整日期時請同時填寫起止日期。'));
  $('editor').append(edit.form);
  edit.form.addEventListener('submit', act(async () => {
    const result = await api('save', { table: kind, ...edit.values(), revision });
    selected = result.result.id;
    await refresh();
    renderEditor(selected);
    return result.backup ? '已保存到本地，已創建備份 ' + result.backup : '沒有需要保存的改動';
  }));
  if (!record) return;
  const remove = element('button', '刪除記錄', { type: 'button' });
  edit.actions.append(remove);
  remove.addEventListener('click', act(async () => {
    if (!window.confirm('刪除這條記錄？系統會先創建備份。')) return '已取消';
    await api('delete', { table: kind, id, confirmed: true, revision });
    selected = undefined;
    await refresh();
    $('editor').replaceChildren(element('p', '已刪除記錄。'));
    return '已刪除並備份';
  }));
  if (kind === 'pop/albums' || kind === 'classical/releases') renderCover(kind, id);
}

function renderCover(kind, id) {
  const cover = element('input', undefined, { type: 'file', accept: 'image/*' });
  cover.setAttribute('aria-label', '選擇封面');
  const upload = element('button', '保存封面');
  const remove = element('button', '移除封面');
  const controls = element('div', undefined, { className: 'controls' });
  controls.append(cover, upload, remove);
  $('editor').append(element('h3', '封面'), controls);
  upload.addEventListener('click', act(async () => {
    const file = cover.files[0];
    if (!file || file.size > 20 * 1024 * 1024) throw new Error('請選擇不超過 20 MiB 的封面文件');
    if (!window.confirm('確認這張封面允許公開？')) return '已取消';
    const encoded = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    await api('cover', { kind: kind.split('/')[0], id, base64: encoded, confirmed: true });
    return '封面已保存為 WebP';
  }));
  remove.addEventListener('click', act(async () => {
    if (!window.confirm('移除這張封面？系統會先創建備份。')) return '已取消';
    await api('cover', { kind: kind.split('/')[0], id, remove: true, confirmed: true });
    return '已移除封面';
  }));
}

async function inputs(input) {
  const files = [...$(input).files];
  if (files.reduce((sum, file) => sum + file.size, 0) > 35 * 1024 * 1024) throw new Error('此批文件過大，請分批導入');
  return Promise.all(files.map(async file => ({ name: file.name, content: await file.text() })));
}

function renderImport(draft, reviewedDecisions = {}, saveCoversByDefault = true) {
  const section = $('import-results');
  section.replaceChildren(element('h3', '導入預覽'));
  for (const error of draft.errors) section.append(element('p', error.file + ' · ' + error.message));
  const decisions = { ...reviewedDecisions };
  const canSaveCover = ({ action, index }) => {
    const source = draft.detail[index];
    return action !== 'skip' && source.source === 'rym' && source.hasCover;
  };
  for (const change of draft.changes) {
    const source = draft.detail[change.index];
    const block = element('article');
    const action = { create: '新增', update: '更新', unchanged: '無變化', match: '待匹配', skip: '跳過' }[change.action];
    block.append(element('strong', change.title + ' · ' + action));
    if (change.fields?.length) block.append(element('p', '變更字段 · ' + change.fields.map(field => labels[field] ?? field).join('、')));
    if (change.needsReview?.length) block.append(element('p', '待補錄 · ' + change.needsReview.map(field => labels[field] ?? field).join('、')));
    const choice = element('select');
    choice.setAttribute('aria-label', '匹配 ' + change.title);
    choice.append(option('', change.action === 'match' ? '請選擇匹配決定' : '保留預覽決定'), option('skip', '跳過此項'));
    if (['match', 'create', 'skip'].includes(change.action) || decisions[change.index]) {
      choice.append(option('new', '作為獨立專輯'));
      for (const album of state.data['pop/albums']) choice.append(option(album.id, album.title + ' · ' + (album.artist ?? '未知藝人')));
    }
    choice.value = decisions[change.index] ?? '';
    choice.addEventListener('change', () => {
      if (choice.value) decisions[change.index] = choice.value;
      else delete decisions[change.index];
      apply.disabled = true;
    });
    block.append(choice);
    if (canSaveCover(change)) block.append(element('p', '此文件包含可保存的內嵌封面。'));
    if (source.listening || change.diff) {
      const detail = element('details');
      detail.append(element('summary', '查看字段差異和原始短評'), element('pre', JSON.stringify({
        changes: change.diff, listening: source.listening, rawReview: source.rawReview
      }, null, 2)));
      block.append(detail);
    }
    section.append(block);
  }
  if (!draft.changes.length) return;

  let saveCovers;
  if (draft.changes.some(canSaveCover)) {
    saveCovers = element('input', undefined, { type: 'checkbox', checked: saveCoversByDefault });
    const label = element('label', undefined, { className: 'check' });
    label.append(saveCovers, ' 隨導入保存 RYM 封面（已有封面會先備份再替換）');
    section.append(label);
  }

  const apply = element('button', '確認寫入', { disabled: draft.changes.some(change => change.action === 'match') });
  const check = element('button', '重新預覽匹配');
  check.addEventListener('click', act(async () => {
    const result = await api('review', { token: draft.token, decisions });
    renderImport(result, decisions, saveCovers?.checked ?? saveCoversByDefault);
    return '已重新計算導入差異';
  }));

  apply.addEventListener('click', act(async () => {
    const autoSave = saveCovers?.checked === true;
    const message = autoSave
      ? '將預覽中的記錄寫入本地數據庫，並保存允許公開的內嵌封面？已有封面會先備份再替換。'
      : '將預覽中的記錄寫入本地正式數據庫？';
    if (!window.confirm(message)) return '已取消';

    const saved = await api('apply', { token: draft.token, decisions: reviewedDecisions, confirmed: true });
    section.replaceChildren(element('p', '導入已寫入本地數據庫。'));
    let failedCovers = 0;

    for (const change of saved.result.filter(canSaveCover)) {
      const saveCover = () => api('import-cover', { token: draft.token, index: change.index, confirmed: true });
      if (autoSave) {
        try {
          await saveCover();
          continue;
        } catch (error) {
          failedCovers++;
          section.append(element('p', change.title + ' · 封面保存失敗：' + error.message));
        }
      }

      const cover = element('button', (autoSave ? '重試保存封面 · ' : '保存封面 · ') + change.title);
      cover.addEventListener('click', act(async () => {
        if (!window.confirm('確認這張封面允許公開？')) return '已取消';
        await saveCover();
        cover.remove();
        return '封面已保存為 WebP';
      }));
      section.append(cover);
    }

    const result = failedCovers ? '導入完成，有封面保存失敗' : '導入完成';
    try {
      await refresh();
    } catch (error) {
      return result + '。資料列表刷新失敗：' + error.message;
    }
    return result;
  }));
  section.append(check, apply);
}

async function gitState() {
  const git = await api('status');
  publishRevision = git.configuration || git.pending || git.branch !== 'main' ? null : git.revision;
  $('public-data').checked = false;
  $('push').disabled = true;
  $('publish-note').textContent = [
    git.configuration ?? git.repository, '分支 ' + git.branch,
    git.remote ? '待推送 ' + git.remote.ahead + ' · 待拉取 ' + git.remote.behind : '尚未讀取遠程 main',
    git.pending ? 'Git 正在進行其他操作' : null,
    git.entries.length - git.candidate.length + ' 項其他工作區改動'
  ].filter(Boolean).join(' · ');
  $('git-files').replaceChildren(
    ...git.candidate.map(row => element('li', row.status + ' ' + row.path)),
    ...(git.pendingCommits ?? []).map(line => element('li', '待推送提交 · ' + line))
  );
  return 'Git 狀態已刷新';
}

const refreshEditorial = contentManager({ api, act });
for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click', () => {
    for (const item of document.querySelectorAll('[data-view]')) {
      item.setAttribute('aria-pressed', String(item === button));
      $(item.dataset.view).hidden = item !== button;
    }
    if (button.dataset.view === 'publish') gitState().catch(error => status(error.message, true));
    if (button.dataset.view === 'editorial') refreshEditorial().catch(error => status(error.message, true));
  });
}
$('table').addEventListener('change', () => {
  selected = undefined;
  renderRows();
  $('editor').replaceChildren(element('p', '請選擇一條記錄，或添加新記錄。'));
});
$('search').addEventListener('input', renderRows);
$('filter').addEventListener('change', renderRows);
$('add').addEventListener('click', () => { selected = undefined; renderRows(); renderEditor(); });
$('source').addEventListener('change', () => {
  const rym = $('source').value === 'rym';
  $('remote-row').hidden = rym;
  $('personal-row').hidden = !rym;
});
$('import-form').addEventListener('submit', act(async () => {
  const source = $('source').value;
  const draft = await api('import', {
    source, files: await inputs('files'), remote: source === 'douban' && $('remote').checked,
    personal: source === 'rym' && $('personal').checked
  });
  await refresh();
  renderImport(draft);
  return '已生成導入預覽';
}));
$('community-form').addEventListener('submit', act(async () => {
  const result = await api('community', { files: await inputs('community-files') });
  await refresh();
  return result.message ?? ('已匹配 ' + result.result.matched + ' 條，成功更新 ' + result.result.updated + ' 條，未匹配 ' + result.result.unmatched.length + ' 條');
}));
$('git-status').addEventListener('click', act(gitState));
$('sync').addEventListener('click', act(async () => {
  const result = await api('sync', {});
  await gitState();
  await refresh();
  return result.message;
}));
$('validate').addEventListener('click', act(async () => (await api('validate', {})).message));
$('preview').addEventListener('click', act(async () => {
  const { url } = await api('preview', {});
  $('links').append(element('a', '打開公開網頁', { href: url, target: '_blank', rel: 'noreferrer' }));
  return '本地網頁預覽已就緒';
}));
$('public-data').addEventListener('change', () => { $('push').disabled = !($('public-data').checked && publishRevision); });
$('push').addEventListener('click', act(async () => {
  const result = await api('publish', { confirmed: $('public-data').checked, revision: publishRevision });
  await gitState();
  if (result.actions) $('links').append(element('a', '查看 Pages 工作流', { href: result.actions, target: '_blank', rel: 'noreferrer' }));
  return result.message;
}));
$('logs').addEventListener('click', act(async () => {
  $('log-list').replaceChildren(...(await api('logs')).map(row => element('li', [new Date(row.at).toLocaleString(), row.action, row.status, row.message].join(' · '))));
  return '日誌已刷新';
}));

refresh().catch(error => status(error.message, true));
