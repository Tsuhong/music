import { readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { root } from '../config.mjs';
import { defaults } from '../../shared/schemas/music.mjs';
import { groupQuarterSelections, managedImage, reviewKinds, roles, sectionKinds } from '../../shared/utils/editorial.mjs';
import { markdownImages } from '../../shared/utils/markdown.mjs';
import { atomicWrite, digest, storage, uid } from '../storage/database.mjs';
import { inputLimit } from '../importers/input.mjs';
import {
  deleteEditorial, editorialList, editorialPreview, importQuarterMarkdown, openEditorial, parseEditorialMarkdown,
  previewEditorialImage, publishEditorial, saveEditorial, uploadEditorialImage
} from '../importers/editorial.mjs';
import { jsonFile } from './files.mjs';

export const editorialUsage = [
  'm editorial list',
  'm editorial open review|quarter [公開 ID] | open-key 草稿 ID',
  'm editorial import Markdown檔 [--key 草稿ID | --target 評論ID | --new]',
  'm editorial import-quarter Markdown檔',
  'm editorial export 草稿ID | save JSON檔',
  'm editorial relate 草稿ID 資料表 音樂ID [--role primary|comparison|reference]',
  'm editorial track 草稿ID 標題 藝人 [--album 專輯ID]',
  'm editorial select 草稿ID albums|tracks 資料表 音樂ID',
  'm editorial image 草稿ID 圖片 [--cover | --source Markdown中的圖片路徑] [--selection 選條ID | --track 單曲ID]',
  'm editorial preview 草稿ID | publish 草稿ID [--confirm]',
  'm editorial delete-draft 草稿ID [--confirm] | delete review|quarter 公開ID [--detach] [--confirm]'
].join('\n');

const folder = join(root, 'local', 'drafts', 'editorial');
const open = key => openEditorial({ key });
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

function base64(path, limit) {
  if (statSync(path).size > limit) throw new Error('檔案超過 ' + (limit / 1024 / 1024) + ' MiB');
  return readFileSync(path).toString('base64');
}

function exportDraft(draft, io) {
  const { id, publishedOn, updatedAt, ...row } = draft.row;
  const body = { key: draft.key, revision: draft.revision, row };
  if (draft.type === 'quarter') {
    body.selections = draft.selections.map(record => {
      const { quarterId, order, ...selection } = record;
      return selection;
    });
    body.tracks = draft.tracks;
  } else if (draft.publishedId) delete body.row.slug;
  const path = join(folder, draft.key + '-' + uid() + '.edit.json');
  atomicWrite(path, JSON.stringify(body, null, 2) + '\n');
  io.print('草稿 ' + draft.key + '｜' + path);
  io.print('編輯後套用：m editorial save "' + path + '"');
}

function previewDraft(draft, io) {
  const { key, row, selections, tracks } = draft;
  const directory = join(folder, key, 'preview', draft.revision);
  const warnings = new Set();
  const assets = new Set();
  let index = 0;
  const render = markdown => {
    const source = markdown ?? '';
    const preview = editorialPreview({ key, markdown: source, assetPrefix: '.', namespace: 'preview-' + ++index });
    for (const warning of preview.warnings) warnings.add(warning);
    for (const ref of markdownImages(source).filter(managedImage)) assets.add(ref);
    return preview.html;
  };
  const cover = (ref, caption) => {
    if (!managedImage(ref)) return '';
    assets.add(ref);
    return '<figure><img src=".' + ref + '" alt=""><figcaption>' + escape(caption) + '</figcaption></figure>';
  };
  const db = storage.read();
  const targetName = target => {
    const item = db[target?.kind]?.find(record => record.id === target.id) ??
      (target?.kind === 'pop/tracks' ? tracks.find(record => record.id === target.id) : null);
    return escape(item ? [item.title, item.artist].filter(Boolean).join(' · ') : target?.id ?? '待選擇音樂');
  };
  const title = escape(row.title || (draft.type === 'quarter' ? row.year + ' ' + row.season : '評論草稿'));
  let content;
  if (draft.type === 'review') {
    content = '<p>' + escape(row.subtitle) + '</p>' + cover(row.cover, row.coverCaption) + render(row.bodyMarkdown) +
      '<h2>關聯音樂</h2><ul>' + row.relatedMusic.map(target => '<li>' + targetName(target) + '</li>').join('') + '</ul>';
  } else {
    content = render(row.introduction) + Object.entries({ albums: '專輯', tracks: '單曲' }).map(([section, label]) => {
      const groups = groupQuarterSelections(selections.filter(item => item.section === section), row.groups, item => item.id);
      return '<h2>' + label + '</h2>' + groups.map(({ heading, selections: items }) => {
        const tag = heading ? 'h4' : 'h3';
        const entries = items.map(item => '<article><' + tag + '>' + targetName(item.target) + '</' + tag + '>' +
          cover(item.cover || tracks.find(track => track.id === item.target?.id)?.cover) + render(item.recommendationMarkdown) + '</article>').join('');
        return heading ? '<section><h3>' + escape(heading.title) + '</h3>' + render(heading.recommendationMarkdown) + entries + '</section>' : entries;
      }).join('');
    }).join('');
  }
  for (const ref of assets) {
    const bytes = previewEditorialImage(key, ref);
    if (bytes) atomicWrite(join(directory, ref.slice(1)), bytes);
    else warnings.add(ref);
  }
  const path = join(directory, 'index.html');
  atomicWrite(path, '<!doctype html><html lang="zh-Hant"><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' file:; style-src \'unsafe-inline\'">' +
    '<title>' + title + '</title><style>body{font:1.1rem/1.65 system-ui;max-width:48rem;margin:2rem auto;padding:0 1rem}' +
    'img{max-width:100%;height:auto}</style><h1>' + title + '</h1>' + content + '</html>');
  io.print('在瀏覽器開啟本機預覽 ' + path);
  for (const warning of warnings) io.print('圖片未關聯或檔案缺失 ' + warning);
}

async function importMarkdown(path, options, io) {
  const result = parseEditorialMarkdown({ base64: base64(path, inputLimit) });
  io.json({ matches: result.matches, drafts: result.drafts });
  if (!options.key && !options.target && !options.new && (result.matches.length || result.drafts.length)) {
    throw new Error('請指定 --key 重開草稿、--target 編輯已公開評論，或用 --new 新建');
  }
  const draft = options.key ? open(options.key) : openEditorial({ type: 'review', id: options.target });
  if (draft.type !== 'review') throw new Error('Markdown 評論須匯入評論草稿');
  const fields = { ...result.fields };
  if (draft.publishedId) delete fields.slug;
  const saved = saveEditorial({ ...draft, row: { ...draft.row, ...fields } });
  exportDraft(saved, io);
}

function addMusic(action, args, options) {
  const [key, first, second, third] = args;
  const draft = open(key);
  if (action === 'relate') {
    if (draft.type !== 'review' || !reviewKinds.includes(first) || options.role && !Object.hasOwn(roles, options.role)) {
      throw new Error('請指定可關聯的音樂資料表和角色');
    }
    if (!storage.read()[first].some(row => row.id === second)) throw new Error('找不到指定音樂');
    draft.row.relatedMusic.push({ kind: first, id: second, ...(options.role ? { role: options.role } : {}) });
  } else {
    if (draft.type !== 'quarter') throw new Error('請指定季度草稿');
    if (action === 'track') {
      if (options.album && !storage.read()['pop/albums'].some(row => row.id === options.album)) throw new Error('找不到指定專輯');
      const id = uid();
      draft.tracks.push({ ...defaults('pop/tracks'), id, title: first, artist: second, albumId: options.album ?? null });
      draft.selections.push({ ...defaults('editorial/selections'), id: uid(), section: 'tracks', target: { kind: 'pop/tracks', id } });
    } else {
      if (!sectionKinds[first]?.includes(second)) throw new Error('選條區塊與資料表不相符');
      const rows = storage.read()[second];
      if (!rows.some(row => row.id === third) && !(second === 'pop/tracks' && draft.tracks.some(row => row.id === third))) {
        throw new Error('找不到指定音樂');
      }
      draft.selections.push({ ...defaults('editorial/selections'), id: uid(), section: first, target: { kind: second, id: third } });
    }
  }
  return saveEditorial(draft);
}

async function image(key, path, options, io) {
  const draft = open(key);
  const row = options.selection ? draft.selections.find(row => row.id === options.selection) :
    options.track ? draft.tracks.find(row => row.id === options.track) : draft.row;
  if (!row) throw new Error('找不到指定選條或單曲');
  const field = options.selection ? 'recommendationMarkdown' : draft.type === 'review' ? 'bodyMarkdown' : 'introduction';
  if (options.cover && row === draft.row && draft.type === 'quarter') throw new Error('請用 --selection 或 --track 設定季度推介的題圖');
  if (options.source && options.track) throw new Error('單曲可設定題圖');
  const result = await uploadEditorialImage({ key, base64: base64(path, 20 * 1024 * 1024),
    source: options.source, markdown: row[field] ?? '' });
  if (options.cover) row.cover = result.ref;
  if (options.source) row[field] = result.markdown;
  io.print(result.ref);
  if (options.cover || options.source) io.print('已儲存草稿 ' + saveEditorial(draft).key);
}

export async function editorial(action, args, options, io) {
  const [first, second] = args;
  switch (action) {
    case 'list': return io.json(editorialList());
    case 'open': return exportDraft(openEditorial({ type: first, id: second }), io);
    case 'open-key':
    case 'export': return exportDraft(open(first), io);
    case 'import': return importMarkdown(first, options, io);
    case 'import-quarter': {
      if (extname(first).toLowerCase() !== '.md') throw new Error('請指定 .md 檔案');
      const { result } = importQuarterMarkdown({ base64: base64(first, inputLimit) });
      return io.json(result);
    }
    case 'save': {
      const input = jsonFile(first);
      if (typeof input.revision !== 'string' || typeof input.key !== 'string') throw new Error('請從 editorial export 取得帶有 revision 的草稿');
      return io.print('已儲存草稿 ' + saveEditorial(input).key);
    }
    case 'relate':
    case 'track':
    case 'select': return exportDraft(addMusic(action, args, options), io);
    case 'image': return image(first, second, options, io);
    case 'preview': return previewDraft(open(first), io);
    case 'publish': {
      const draft = open(first);
      previewDraft(draft, io);
      if (await io.confirm('確認將草稿寫入正式公開資料？', options.confirm)) {
        const { changed, result } = publishEditorial({ key: first, revision: draft.revision, confirmed: true });
        io.json({ id: result.id, changed });
      }
      return;
    }
    case 'delete-draft': {
      const { revision } = open(first);
      if (await io.confirm('確認刪除草稿 ' + first + '？', options.confirm)) {
        deleteEditorial({ key: first, revision, confirmed: true });
        io.print('已刪除草稿。');
      }
      return;
    }
    case 'delete': {
      const revision = digest(storage.read());
      if (await io.confirm('確認刪除公開內容 ' + second + '？', options.confirm)) {
        deleteEditorial({ type: first, id: second, revision, confirmed: true, detach: options.detach });
        io.print('已刪除公開內容。');
      }
      return;
    }
    default: throw new Error(editorialUsage);
  }
}
