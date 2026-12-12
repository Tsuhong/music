import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { load, JSON_SCHEMA } from 'js-yaml';
import { root } from '../config.mjs';
import { assertValid, atomicWrite, createStorage, digest, json, uid } from '../storage/database.mjs';
import { encodeCover } from '../storage/covers.mjs';
import { assetRefs, editorialCoverDir, imageName, imageRef, readEditorialImage } from '../storage/editorial-assets.mjs';
import { dateOnly, defaults } from '../../shared/schemas/music.mjs';
import { categories, managedImage, reviewSlug } from '../../shared/utils/editorial.mjs';
import { markdownImages, renderMarkdown, replaceMarkdownImage } from '../../shared/utils/markdown.mjs';
import { traditionalChinese } from '../../shared/utils/traditional-chinese.mjs';
import { currentSeason, seasonInfo, shanghaiDate } from '../../shared/utils/seasons.mjs';

const table = type => ({ review: 'editorial/reviews', quarter: 'editorial/quarters' })[type];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sections = ['albums', 'tracks'];
const assetList = (type, row, selections, tracks) => ({
  'editorial/reviews': type === 'review' ? [row] : [],
  'editorial/quarters': type === 'quarter' ? [row] : [],
  'editorial/selections': selections,
  'pop/tracks': tracks
});

export function createEditorial(workspace = root) {
  const storage = createStorage(workspace);
  const directory = join(workspace, 'local', 'drafts', 'editorial');
  const draftFile = key => join(directory, key + '.json');
  const draftAssets = key => join(directory, key);

  function readDraft(key, revision) {
    if (typeof key !== 'string' || !uuid.test(key) || !existsSync(draftFile(key))) throw new Error('草稿不存在');
    const draft = JSON.parse(readFileSync(draftFile(key), 'utf8'));
    if (revision !== undefined && digest(draft) !== revision) throw new Error('草稿已变更，请重新打开');
    return draft;
  }

  const versioned = draft => ({ ...draft, revision: digest(draft) });
  function writeDraft(draft) {
    atomicWrite(draftFile(draft.key), json(draft));
    return versioned(draft);
  }

  function clearDraft(key) {
    rmSync(draftFile(key), { force: true });
    if (!existsSync(draftAssets(key))) return;
    for (const entry of readdirSync(draftAssets(key), { withFileTypes: true })) {
      if (entry.isFile() && imageName.test(entry.name)) rmSync(join(draftAssets(key), entry.name));
    }
  }

  function versions(db, type, id) {
    return {
      row: db[table(type)].find(row => row.id === id) ?? null,
      selections: type === 'quarter' ? db['editorial/selections'].filter(row => row.quarterId === id) : []
    };
  }

  function editorialList() {
    const drafts = existsSync(directory) ? readdirSync(directory)
      .filter(file => file.endsWith('.json') && uuid.test(file.slice(0, -5))).map(file => readDraft(file.slice(0, -5))) : [];
    const db = storage.read();
    return {
      drafts: drafts.map(({ key, type, publishedId, row, saved }) => ({
        key, type, saved, publishedId, title: row.title, slug: row.slug, category: row.category, year: row.year, season: row.season
      })),
      reviews: db['editorial/reviews'].map(({ id, title, category, writtenOn, slug }) => ({ id, title, category, writtenOn, slug })),
      quarters: db['editorial/quarters'].map(({ id, year, season, title }) => ({ id, year, season, title }))
    };
  }

  function openEditorial({ key, type, id }) {
    if (key) return versioned(readDraft(key));
    if (!['review', 'quarter'].includes(type)) throw new Error('内容类型无效');
    if (id) {
      const existing = editorialList().drafts.find(row => row.type === type && row.publishedId === id);
      if (existing) return versioned(readDraft(existing.key));
    }
    const previous = versions(storage.read(), type, id);
    if (id && !previous.row) throw new Error('公开内容不存在');
    const season = seasonInfo(currentSeason());
    const initial = type === 'review' ? { writtenOn: shanghaiDate() } : { year: season.year, season: season.season };
    return writeDraft({
      key: uid(), entityId: previous.row?.id ?? uid(), type, publishedId: id ?? null, baseline: digest(previous),
      row: previous.row ?? { ...defaults(table(type)), ...initial },
      selections: previous.selections.sort((a, b) => a.order - b.order), tracks: []
    });
  }

  function formFields(kind, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('编辑表单无效');
    return Object.fromEntries(Object.entries(defaults(kind)).map(([key, fallback]) => [key, input[key] ?? fallback]));
  }

  function formRows(value, label) {
    if (!Array.isArray(value) || value.some(row => !row || typeof row !== 'object' || Array.isArray(row) || !uuid.test(row.id))) {
      throw new Error(label + '记录无效');
    }
    return value;
  }

  function saveEditorial(body) {
    if (typeof body.revision !== 'string') throw new Error('请重新打开草稿');
    const draft = readDraft(body.key, body.revision);
    draft.row = formFields(table(draft.type), body.row);
    if (draft.type === 'quarter') {
      const period = seasonInfo(String(draft.row.year).padStart(4, '0') + '-' + draft.row.season);
      if (period && !draft.publishedId) {
        const { quarters, drafts } = editorialList();
        if (quarters.some(row => row.id === period.id) || drafts.some(row =>
          row.type === 'quarter' && row.saved && row.key !== draft.key && row.year === period.year && row.season === period.season)) {
          throw new Error(period.title + ' 已有公开版本或草稿，请从列表编辑');
        }
      }
      draft.selections = formRows(body.selections, '推介').map(row => ({ ...formFields('editorial/selections', row), id: row.id }));
      draft.tracks = formRows(body.tracks, '单曲').map(row => ({ ...formFields('pop/tracks', row), id: row.id }));
    }
    return writeDraft({ ...draft, saved: true });
  }

  function manualRecord(kind, id, input, previous) {
    const fields = formFields(kind, input);
    const locks = new Set(previous?.locks), fieldSources = { ...previous?.fieldSources };
    for (const [key, value] of Object.entries(fields)) {
      if (!previous || json(previous[key]) !== json(value)) {
        locks.add(key);
        fieldSources[key] = 'manual';
      }
    }
    return { id, ...fields, locks: [...locks].sort(), fieldSources };
  }

  function publishEditorial({ key, revision, confirmed }) {
    if (confirmed !== true || typeof revision !== 'string') throw new Error('请先确认公开这份草稿');
    const draft = readDraft(key, revision);
    const { type, publishedId } = draft;
    const supplied = new Map(assetRefs(assetList(type, draft.row, draft.selections, draft.tracks), false).flatMap(ref => {
      const bytes = readEditorialImage(draftAssets(key), ref);
      return bytes ? [[ref, bytes]] : [];
    }));
    const result = storage.update(db => {
      const previous = versions(db, type, publishedId);
      if (digest(previous) !== draft.baseline) throw new Error('公开版本已经改变，请检查公开内容并重新创建编辑草稿');
      const kind = table(type);
      const now = new Date();
      let id = draft.entityId;
      if (type === 'quarter') {
        const season = seasonInfo(String(draft.row.year).padStart(4, '0') + '-' + draft.row.season);
        if (!season || season.year !== draft.row.year) throw new Error('请输入有效的季节年份');
        id = season.id;
        if (publishedId && publishedId !== id) throw new Error('已公开季节的 ID 固定，请为其他季节新建一期');
        if (!publishedId && db[kind].some(row => row.id === id)) throw new Error(id + ' 已有公开版本，请从列表编辑');
        const priorSelections = new Map(previous.selections.map(row => [row.id, row]));
        const next = sections.flatMap(section => draft.selections.filter(row => row.section === section)
          .map((row, index) => manualRecord('editorial/selections', row.id, { ...row, section, quarterId: id, order: index + 1 },
            priorSelections.get(row.id))));
        if (next.length !== draft.selections.length) throw new Error('推介区块无效');
        const trackIds = new Set(next.filter(row => row.target?.kind === 'pop/tracks').map(row => row.target.id));
        for (const track of draft.tracks.filter(row => trackIds.has(row.id))) {
          if (db['pop/tracks'].some(row => row.id === track.id)) throw new Error('单曲 ID 已存在，请从音乐库重新选择');
          db['pop/tracks'].push(manualRecord('pop/tracks', track.id, track));
        }
        db['editorial/selections'] = db['editorial/selections'].filter(row => row.quarterId !== id).concat(next);
      } else {
        draft.row.slug = previous.row?.slug ?? (draft.row.slug || 'review-' + id);
      }
      const row = manualRecord(kind, id, {
        ...draft.row, publishedOn: previous.row?.publishedOn ?? shanghaiDate(now), updatedAt: now.toISOString()
      }, previous.row);
      db[kind] = db[kind].filter(record => record.id !== id).concat(row);
      assertValid(db);
      return row;
    }, undefined, supplied);
    clearDraft(key);
    return result;
  }

  function deleteEditorial({ type, id, key, revision, confirmed, detach }) {
    if (confirmed !== true) throw new Error('请先确认删除');
    if (key) {
      if (typeof revision !== 'string') throw new Error('请重新打开草稿');
      readDraft(key, revision);
      clearDraft(key);
      return {};
    }
    if (!['review', 'quarter'].includes(type)) throw new Error('内容类型无效');
    if (typeof revision !== 'string') throw new Error('请刷新公开数据');
    return storage.update(db => {
      const kind = table(type);
      if (!db[kind].some(row => row.id === id)) throw new Error('公开内容不存在');
      db[kind] = db[kind].filter(row => row.id !== id);
      if (type === 'quarter') db['editorial/selections'] = db['editorial/selections'].filter(row => row.quarterId !== id);
      else if (detach === true) {
        db['editorial/selections'] = db['editorial/selections'].map(row => row.reviewId === id
          ? manualRecord('editorial/selections', row.id, { ...row, reviewId: null }, row) : row);
      }
      return {};
    }, revision);
  }

  function parseEditorialMarkdown({ base64 }) {
    if (typeof base64 !== 'string') throw new Error('请选择 UTF-8 Markdown 文件');
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(base64, 'base64'));
    const front = /^(?:\uFEFF)?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
    const meta = front ? load(front[1], { schema: JSON_SCHEMA }) ?? {} : {};
    if (typeof meta !== 'object' || Array.isArray(meta)) throw new Error('YAML front matter 需要键值对');
    const bodyMarkdown = front ? raw.slice(front[0].length) : raw;
    const string = value => typeof value === 'string' && value.trim() ? value.trim() : null;
    const title = string(meta.title) ?? bodyMarkdown.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? null;
    const slug = reviewSlug(meta.slug) ? meta.slug : null;
    const fields = Object.fromEntries(Object.entries({
      title, slug, subtitle: string(meta.subtitle), excerpt: string(meta.excerpt ?? meta.summary),
      writtenOn: dateOnly(meta.writtenOn ?? meta.date),
      category: typeof meta.category === 'string' && Object.hasOwn(categories, meta.category) ? meta.category : null,
      tags: Array.isArray(meta.tags) ? meta.tags.filter(value => string(value)).map(value => value.trim()) : null,
      bodyMarkdown
    }).filter(([, value]) => value !== null));
    const db = storage.read();
    const matches = db['editorial/reviews'].filter(row =>
      row.id === meta.id || row.slug === slug || digest(row.bodyMarkdown.trim()) === digest(bodyMarkdown.trim()) ||
      (title && row.title === title)
    ).map(({ id, slug, title }) => ({ id, slug, title }));
    const drafts = editorialList().drafts.filter(row => row.type === 'review').flatMap(row => {
      const draft = readDraft(row.key);
      return draft.entityId === meta.id || (slug && draft.row.slug === slug) ||
        digest(draft.row.bodyMarkdown.trim()) === digest(bodyMarkdown.trim()) ? [row] : [];
    });
    return { fields, matches, drafts };
  }

  async function uploadEditorialImage({ key, base64, markdown, source }) {
    readDraft(key);
    if (typeof base64 !== 'string') throw new Error('请选择图片');
    const bytes = await encodeCover(Buffer.from(base64, 'base64'), { bitmapOnly: true });
    const ref = imageRef(bytes);
    readDraft(key);
    atomicWrite(join(draftAssets(key), ref.split('/').at(-1)), bytes);
    if (typeof source === 'string' && typeof markdown === 'string') {
      const updated = replaceMarkdownImage(markdown, source, ref);
      if (markdownImages(updated).includes(source)) throw new Error('无法自动替换图片，请将图片路径改为 ' + ref);
      return { ref, markdown: updated };
    }
    return { ref };
  }

  function editorialPreview({ key, markdown, title }) {
    readDraft(key);
    if (typeof markdown !== 'string') throw new Error('Markdown 格式无效');
    const warnings = markdownImages(markdown).filter(src =>
      !managedImage(src) || !readEditorialImage(draftAssets(key), src) && !readEditorialImage(editorialCoverDir(workspace), src));
    return {
      ...renderMarkdown(markdown, { assetPrefix: '/editorial-preview/' + key, linkPrefix: '', namespace: 'preview' }),
      warnings, title: typeof title === 'string' ? traditionalChinese(title) : null
    };
  }

  function previewEditorialImage(key, ref) {
    readDraft(key);
    return readEditorialImage(draftAssets(key), ref) ?? readEditorialImage(editorialCoverDir(workspace), ref);
  }

  return {
    editorialList, openEditorial, saveEditorial, publishEditorial, deleteEditorial, parseEditorialMarkdown,
    uploadEditorialImage, editorialPreview, previewEditorialImage
  };
}

export const {
  editorialList, openEditorial, saveEditorial, publishEditorial, deleteEditorial, parseEditorialMarkdown,
  uploadEditorialImage, editorialPreview, previewEditorialImage
} = createEditorial();
