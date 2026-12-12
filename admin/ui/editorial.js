import { element, option, display } from './forms.js';
import { categories, roles, reviewKinds, sectionKinds } from '/editorial.mjs';
import { compareSeasons, seasonInfo, seasonNames } from '/seasons.mjs';

const kindNames = { 'pop/albums': '現代專輯', 'classical/works': '古典作品', 'classical/recordings': '古典錄音',
  'classical/releases': '古典唱片', 'pop/tracks': '單曲' };
const region = document.getElementById('editorial');
const label = (name, control) => { const node = element('label', name); node.append(control); return node; };
const input = (type, value) => element('input', undefined, { type, value: value ?? '' });
const select = (choices, value) => {
  const node = element('select');
  node.append(...choices.map(([key, title]) => option(key, title)));
  node.value = value ?? '';
  return node;
};
const button = (title, onClick) => {
  const node = element('button', title, { type: 'button' });
  node.addEventListener('click', onClick);
  return node;
};
const fileBase64 = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(',')[1]);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});
const lines = value => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const field = (record, key, name, { type = 'text', choices, nullable = false, readOnly = false } = {}) => {
  const control = choices ? select(choices, record[key]) : type === 'textarea' ?
    element('textarea', undefined, { value: Array.isArray(record[key]) ? record[key].join('\n') : record[key] ?? '' }) :
    input(type, record[key]);
  control.disabled = readOnly;
  control.addEventListener('input', () => {
    record[key] = ['tags', 'links'].includes(key) ? lines(control.value) :
      type === 'number' ? (control.value ? Number(control.value) : null) :
        nullable && !control.value.trim() ? null : control.value;
  });
  return label(name, control);
};

export function contentManager({ api, act }) {
  let type = 'review', draft, state, lists;
  const search = input('search'), category = select([['', '全部類別'], ...Object.entries(categories)], '');
  const status = select([['', '全部狀態'], ['draft', '有草稿'], ['public', '已公開']], '');
  const editor = element('section', undefined, { className: 'contentEditor' });
  const records = element('div', undefined, { className: 'contentRecords' });
  const reviews = button('音樂評論', () => switchType('review'));
  const quarters = button('季度推介', () => switchType('quarter'));
  const toolbar = element('div', undefined, { className: 'controls' });
  toolbar.append(label('搜尋內容', search), label('狀態', status), label('類別', category),
    button('新建', act(async () => open({ type }))));
  const tabs = element('nav');
  tabs.setAttribute('aria-label', '內容管理');
  tabs.append(reviews, quarters);
  const workspace = element('div', undefined, { className: 'workspace' });
  workspace.append(records, editor);
  region.append(tabs, toolbar, workspace);
  for (const control of [search, category, status]) control.addEventListener('input', renderList);

  async function refresh() {
    [state, lists] = await Promise.all([api('data'), api('editorial-list')]);
    renderList();
  }

  function switchType(next) {
    if (type === next || !confirmMove()) return;
    type = next;
    draft = null;
    editor.replaceChildren();
    renderList();
  }

  function renderList() {
    reviews.setAttribute('aria-pressed', String(type === 'review'));
    quarters.setAttribute('aria-pressed', String(type === 'quarter'));
    category.parentElement.hidden = type !== 'review';
    if (!lists) return;
    const drafts = lists.drafts.filter(row => row.type === type);
    const published = (type === 'review' ? lists.reviews : lists.quarters).map(row => {
      const pending = drafts.find(item => item.publishedId === row.id);
      return { ...row, key: pending?.key, public: true };
    });
    if (type === 'quarter') published.sort((a, b) => compareSeasons(a.id, b.id));
    else published.sort((a, b) => b.writtenOn.localeCompare(a.writtenOn));
    const term = search.value.trim().toLowerCase();
    const entries = [...drafts.filter(row => !row.publishedId), ...published].filter(row =>
      (type !== 'review' || !category.value || row.category === category.value) &&
      (!status.value || (status.value === 'draft' ? row.key : row.public)) &&
      [row.title, row.slug, row.id, row.year, seasonNames[row.season]].join(' ').toLowerCase().includes(term));
    records.replaceChildren(...entries.map(row => {
      const season = type === 'quarter' && row.year ? row.year + ' ' + seasonNames[row.season] : '';
      const title = [season, row.title].filter(Boolean).join(' · ') || '未命名評論';
      return button(title + ' · ' + (row.public ? row.key ? '已公開，有修改草稿' : '已公開' : '草稿'),
        act(async () => open(row.key ? { key: row.key } : { type, id: row.id })));
    }));
    if (!entries.length) records.append(element('p', '沒有符合條件的內容。'));
  }

  let clean;
  const payload = () => ({ key: draft.key, revision: draft.revision, row: draft.row, selections: draft.selections, tracks: draft.tracks });
  const confirmMove = () => !draft || clean === JSON.stringify(payload()) || window.confirm('當前有未保存的表單修改。離開此編輯器？');
  async function open(params) {
    if (!confirmMove()) return '繼續編輯當前表單';
    draft = await api('editorial-open', params);
    clean = JSON.stringify(payload());
    await refresh();
    renderEditor();
    return '草稿已打開';
  }

  async function save() {
    draft.revision = (await api('editorial-save', payload())).revision;
    clean = JSON.stringify(payload());
    await refresh();
  }

  function finish() {
    draft = null;
    editor.replaceChildren();
    return refresh();
  }

  function renderEditor() {
    const actions = element('div', undefined, { className: 'actions' });
    actions.append(button('保存草稿', act(async () => { await save(); renderEditor(); return '草稿已保存'; })),
      button(draft.publishedId ? '確認更新公開版本' : '確認公開', act(async () => {
        if (!window.confirm('將當前內容及其關聯的草稿單曲和圖片寫入正式數據？')) return '已取消';
        await save();
        await api('editorial-publish', { key: draft.key, revision: draft.revision, confirmed: true });
        await finish();
        return '已寫入正式數據';
      })),
      button('丟棄草稿', act(async () => {
        if (!window.confirm('永久刪除這份本地草稿？')) return '已取消';
        await api('editorial-delete', { key: draft.key, revision: draft.revision, confirmed: true });
        await finish();
        return '已丟棄草稿';
      })));
    if (draft.publishedId) actions.append(button('刪除公開內容', act(async () => {
      if (!window.confirm(type === 'review' ? '刪除公開評論並解除推介中對它的顯式關聯？' : '刪除這期推介及其條目？')) return '已取消';
      await api('editorial-delete', { type, id: draft.publishedId, confirmed: true, detach: true, revision: state.revision });
      await api('editorial-delete', { key: draft.key, revision: draft.revision, confirmed: true });
      await finish();
      return '已刪除公開內容';
    })));
    editor.replaceChildren(element('h2', draft.publishedId ? '編輯公開內容的草稿' : type === 'review' ? '評論草稿' : '推介草稿'));
    if (type === 'review') renderReview();
    else renderQuarter();
    editor.append(actions);
  }

  async function upload(file, extra = {}) {
    if (!file) throw new Error('請選擇圖片');
    return api('editorial-image', { key: draft.key, base64: await fileBase64(file), ...extra });
  }

  function cover(record, title = '題圖') {
    const group = element('div', undefined, { className: 'contentCover' });
    const file = input('file');
    file.accept = 'image/png,image/jpeg,image/webp,image/avif,image/gif,image/tiff';
    group.append(label(title, file), button('上傳圖片', act(async () => {
      record.cover = (await upload(file.files[0])).ref;
      renderEditor();
      return '圖片已加入草稿';
    })));
    if (record.cover) group.append(element('img', undefined, { src: '/editorial-preview/' + draft.key + record.cover, alt: title }),
      button('移除圖片', () => { record.cover = null; renderEditor(); }));
    return group;
  }

  function markdown(record, key, title) {
    const group = element('div', undefined, { className: 'contentMarkdown' });
    const area = field(record, key, title, { type: 'textarea', nullable: key === 'introduction' });
    const text = area.querySelector('textarea');
    const actions = element('div', undefined, { className: 'actions' });
    const result = element('div', undefined, { className: 'contentPreview' });
    const preview = async () => {
      const { html, warnings } = await api('editorial-preview', { key: draft.key, markdown: text.value });
      result.innerHTML = html;
      for (const source of warnings) {
        const file = input('file');
        file.accept = 'image/*';
        const row = element('div', undefined, { className: 'controls' });
        row.append(label('補齊圖片 · ' + source, file), button('關聯此圖片', act(async () => {
          const updated = await upload(file.files[0], { source, markdown: text.value });
          record[key] = text.value = updated.markdown;
          return preview();
        })));
        result.append(row);
      }
      return warnings.length ? '請補齊預覽裏列出的圖片' : 'Markdown 預覽已更新';
    };
    const file = input('file');
    file.accept = 'image/*';
    actions.append(button('預覽 Markdown', act(preview)), label('插入正文圖片', file), button('上傳並插入', act(async () => {
      const { ref } = await upload(file.files[0]);
      text.setRangeText('\n![](' + ref + ')\n', text.selectionStart, text.selectionEnd, 'end');
      record[key] = text.value;
      await preview();
      return '圖片已插入，可在方括號內補充替代文字';
    })));
    group.append(area, actions, result);
    return group;
  }

  function libraryName(kind, row) {
    const info = display(row, kind, state.data);
    const composer = kind === 'classical/works' ? state.data['classical/composers'].find(item => item.id === row.composerId)?.name : null;
    return [info, row.artist, composer, row.label, row.ensemble, row.conductor, kindNames[kind], row.id].filter(Boolean).join(' · ');
  }

  function picker(kinds, onAdd) {
    const group = element('div', undefined, { className: 'controls' });
    const filter = input('search');
    const choices = element('select');
    const library = kinds.flatMap(kind => [...state.data[kind], ...(kind === 'pop/tracks' ? draft.tracks : [])]
      .map(row => ({ kind, id: row.id, label: libraryName(kind, row) })));
    const update = () => {
      const term = filter.value.trim().toLowerCase();
      choices.replaceChildren(option('', '請選擇音樂'), ...library.filter(row => row.label.toLowerCase().includes(term))
        .map(row => option(row.kind + ':' + row.id, row.label)));
    };
    update();
    filter.addEventListener('input', update);
    group.append(label('搜尋音樂庫', filter), label('搜尋結果', choices), button('添加關聯', act(() => {
      if (!choices.value) throw new Error('請選擇音樂');
      const [kind, id] = choices.value.split(':');
      onAdd({ kind, id });
      return '已添加到草稿表單';
    })));
    return group;
  }

  function arrange(rows, index, remove, reorder) {
    const tools = element('div', undefined, { className: 'actions' });
    for (const [offset, name] of [[-1, '上移'], [1, '下移']]) {
      const move = button(name, () => {
        [rows[index], rows[index + offset]] = [rows[index + offset], rows[index]];
        reorder?.();
        renderEditor();
        editor.querySelectorAll('[data-entry-id]').forEach(node => {
          if (node.dataset.entryId === entryId(rows[index + offset])) node.querySelector('button:not(:disabled)')?.focus();
        });
      });
      move.disabled = index + offset < 0 || index + offset >= rows.length;
      tools.append(move);
    }
    tools.append(button('移除', () => { remove(); renderEditor(); }));
    return tools;
  }

  const entryId = row => row.kind ? row.kind + ':' + row.id : row.id;
  function renderReview() {
    const row = draft.row;
    const md = input('file');
    md.accept = '.md,text/markdown';
    const importTools = element('div', undefined, { className: 'controls' });
    importTools.append(label('UTF-8 Markdown 文件', md), button('讀取到草稿', act(async () => {
      if (!md.files[0] || !/\.md$/i.test(md.files[0].name)) throw new Error('請選擇 .md 文件');
      const { fields, matches, drafts } = await api('editorial-import', { base64: await fileBase64(md.files[0]) });
      const duplicates = [...matches, ...drafts.filter(item => item.key !== draft.key)];
      if (duplicates.length && !window.confirm('可能重複的內容：' + duplicates.map(item => item.title + ' (' + (item.slug || '草稿') + ')').join('、') +
        '。繼續填入當前草稿？也可取消並打開原記錄。')) return '導入已取消';
      if ((row.bodyMarkdown || row.title) && !window.confirm('用導入字段替換當前草稿對應字段？')) return '導入已取消';
      if (draft.publishedId) delete fields.slug;
      Object.assign(row, fields);
      await save();
      renderEditor();
      return '導入內容已保存為本地草稿';
    })));
    const fields = element('div', undefined, { className: 'edit-fields' });
    fields.append(field(row, 'title', '標題'), field(row, 'subtitle', '副標題', { nullable: true }),
      field(row, 'slug', 'URL slug（留空自動生成）', { readOnly: Boolean(draft.publishedId) }),
      field(row, 'writtenOn', '寫作日期', { type: 'date' }), field(row, 'category', '類別', { choices: Object.entries(categories) }),
      field(row, 'tags', '標籤（每行一個）', { type: 'textarea' }), field(row, 'excerpt', '摘要', { type: 'textarea', nullable: true }),
      field(row, 'coverCaption', '題圖圖注', { nullable: true }));
    const relations = element('div');
    relations.append(element('h3', '關聯音樂'), picker(reviewKinds, target => {
      if (row.relatedMusic.some(item => entryId(item) === entryId(target))) throw new Error('已關聯這條音樂');
      row.relatedMusic.push({ ...target, role: row.relatedMusic.length ? 'reference' : 'primary' });
      renderEditor();
    }));
    row.relatedMusic.forEach((target, index, rows) => {
      const entry = element('div', undefined, { className: 'contentEntry' });
      entry.dataset.entryId = entryId(target);
      entry.append(element('p', libraryName(target.kind, state.data[target.kind].find(item => item.id === target.id) ?? target)),
        field(target, 'role', '關聯角色', { choices: [['', '未指定'], ...Object.entries(roles)], nullable: true }),
        arrange(rows, index, () => rows.splice(index, 1)));
      relations.append(entry);
    });
    editor.append(importTools, fields, cover(row), markdown(row, 'bodyMarkdown', '正文 Markdown'), relations);
  }

  function addSelection(section, target) {
    if (draft.selections.some(item => item.section === section && entryId(item.target) === entryId(target))) {
      throw new Error('這條音樂已在本期區塊中');
    }
    draft.selections.push({ id: crypto.randomUUID(), section, target, recommendationMarkdown: '', cover: null, links: [], reviewId: null });
  }

  function trackEditor() {
    const group = element('details');
    group.append(element('summary', '從專輯曲目創建單曲，或手動錄入'));
    const draftTrack = { title: '', artist: '', albumId: null, durationSeconds: null, releaseYear: null, links: [], cover: null };
    const albumSearch = input('search');
    const album = element('select');
    const albums = state.data['pop/albums'];
    const populateAlbums = () => {
      const term = albumSearch.value.trim().toLowerCase();
      album.replaceChildren(option('', '無所屬專輯'), ...albums.filter(record => libraryName('pop/albums', record).toLowerCase().includes(term))
        .map(record => option(record.id, libraryName('pop/albums', record))));
      album.value = draftTrack.albumId ?? '';
    };
    populateAlbums();
    albumSearch.addEventListener('input', populateAlbums);
    const tracks = element('select');
    const fields = element('div', undefined, { className: 'edit-fields' });
    const updateFields = () => fields.replaceChildren(field(draftTrack, 'title', '曲名'), field(draftTrack, 'artist', '藝人'),
      field(draftTrack, 'releaseYear', '發行年', { type: 'number' }), field(draftTrack, 'durationSeconds', '時長（秒）', { type: 'number' }),
      field(draftTrack, 'links', '聆聽鏈接（每行一個 HTTPS 鏈接）', { type: 'textarea' }));
    const updateTracks = () => {
      const record = albums.find(item => item.id === album.value);
      draftTrack.albumId = record?.id ?? null;
      tracks.replaceChildren(option('', '手動輸入曲名'), ...(record?.tracks ?? []).map((track, index) =>
        option(String(index), (index + 1) + ' · ' + track.title + (track.durationSeconds ? ' · ' + track.durationSeconds + ' 秒' : ''))));
      if (record) Object.assign(draftTrack, { artist: record.artist ?? '', releaseYear: record.year });
      updateFields();
    };
    album.addEventListener('change', updateTracks);
    tracks.addEventListener('change', () => {
      const selected = albums.find(item => item.id === draftTrack.albumId)?.tracks[Number(tracks.value)];
      if (tracks.value && selected) Object.assign(draftTrack, selected);
      updateFields();
    });
    updateTracks();
    group.append(label('搜尋所屬專輯', albumSearch), label('所屬專輯', album), label('專輯曲目', tracks), fields,
      button('加入單曲推介', act(() => {
        if (!draftTrack.title.trim() || !draftTrack.artist.trim()) throw new Error('請輸入曲名及藝人');
        const matches = [...state.data['pop/tracks'], ...draft.tracks].filter(item =>
          item.albumId === draftTrack.albumId && item.title.trim().toLowerCase() === draftTrack.title.trim().toLowerCase() &&
          item.artist.trim().toLowerCase() === draftTrack.artist.trim().toLowerCase());
        if (matches.length) {
          const candidate = select([['', '選擇已有單曲'], ...matches.map(item => [item.id, libraryName('pop/tracks', item)])], '');
          group.append(label('發現可能相同的單曲，請核對後複用或創建獨立記錄', candidate),
            button('複用所選單曲', act(() => {
              if (!candidate.value) throw new Error('請選擇已有單曲');
              addSelection('tracks', { kind: 'pop/tracks', id: candidate.value });
              renderEditor();
              return '已複用單曲';
            })), button('確認創建獨立記錄', act(createTrack)));
          return '請確認單曲匹配';
        }
        return createTrack();
      })));
    function createTrack() {
      const id = crypto.randomUUID();
      draft.tracks.push({ ...draftTrack, id });
      addSelection('tracks', { kind: 'pop/tracks', id });
      renderEditor();
      return '已加入私有單曲草稿';
    }
    return group;
  }

  function renderQuarter() {
    const row = draft.row;
    const seasonFields = element('div', undefined, { className: 'edit-fields' });
    const range = element('p');
    const updateRange = () => {
      const info = seasonInfo(String(row.year).padStart(4, '0') + '-' + row.season);
      const duplicate = info && (lists.quarters.some(item => item.id === info.id) && draft.publishedId !== info.id ||
        lists.drafts.some(item => item.key !== draft.key && item.type === 'quarter' && item.year === row.year && item.season === row.season));
      range.textContent = info ? info.title + ' · ' + info.startsOn + ' 至 ' + info.endsOn + (duplicate ? ' · 已有同季公開內容或草稿' : '') : '請輸入有效年份。';
    };
    seasonFields.append(field(row, 'year', '季節起始年份', { type: 'number', readOnly: Boolean(draft.publishedId) }),
      field(row, 'season', '季節', { choices: Object.entries(seasonNames), readOnly: Boolean(draft.publishedId) }),
      field(row, 'title', '本期主題', { nullable: true }));
    seasonFields.addEventListener('input', updateRange);
    updateRange();
    const issues = element('div', undefined, { className: 'contentPreview' });
    const preview = button('預覽整期草稿', act(async () => {
      const introduction = await api('editorial-preview', {
        key: draft.key, markdown: row.introduction ?? '', title: row.title
      });
      issues.replaceChildren(element('h3', range.textContent), element('p', introduction.title));
      const sections = [['編者按', row.introduction], ...draft.selections.map(item => {
        const target = item.target;
        const music = [...state.data[target.kind], ...draft.tracks].find(record => record.id === target.id);
        return [music?.title ?? target.id, item.recommendationMarkdown];
      })];
      for (const [index, [heading, source]] of sections.entries()) {
        if (!source) continue;
        const result = index === 0 ? introduction : await api('editorial-preview', { key: draft.key, markdown: source });
        const copy = element('div');
        copy.innerHTML = result.html;
        issues.append(element('h4', heading), copy);
        if (result.warnings.length) issues.append(element('p', '未關聯圖片：' + result.warnings.join('、')));
      }
      return '整期草稿預覽已更新';
    }));
    editor.append(seasonFields, range, markdown(row, 'introduction', '編者按 Markdown'), preview, issues);
    for (const [section, title] of [['albums', '專輯'], ['tracks', '單曲']]) {
      const group = element('section');
      const entries = draft.selections.filter(row => row.section === section);
      group.append(element('h3', title), picker(sectionKinds[section], target => { addSelection(section, target); renderEditor(); }));
      if (section === 'tracks') group.append(trackEditor());
      entries.forEach((entry, index) => {
        const item = element('div', undefined, { className: 'contentEntry' });
        item.dataset.entryId = entry.id;
        const target = entry.target;
        const privateTrack = draft.tracks.find(row => row.id === target.id);
        const music = state.data[target.kind].find(row => row.id === target.id) ?? privateTrack ?? target;
        item.append(element('h4', libraryName(target.kind, music)), markdown(entry, 'recommendationMarkdown', '推介語 Markdown'),
          field(entry, 'reviewId', '關聯已公開長評', { choices: [['', '自動關聯'], ...lists.reviews.map(row => [row.id, row.title])], nullable: true }),
          field(entry, 'links', '聆聽鏈接（每行一個 HTTPS 鏈接）', { type: 'textarea' }), cover(entry, '本期封面覆蓋'));
        if (privateTrack) {
          const metadata = element('details');
          metadata.append(element('summary', '編輯草稿單曲'), field(privateTrack, 'title', '曲名'),
            field(privateTrack, 'artist', '藝人'), field(privateTrack, 'releaseYear', '發行年', { type: 'number' }),
            field(privateTrack, 'durationSeconds', '時長（秒）', { type: 'number' }),
            field(privateTrack, 'links', '單曲聆聽鏈接（每行一個 HTTPS 鏈接）', { type: 'textarea' }), cover(privateTrack, '獨立單曲封面'));
          item.append(metadata);
        }
        item.append(arrange(entries, index, () => {
          draft.selections = draft.selections.filter(row => row.id !== entry.id);
        }, () => {
          draft.selections = draft.selections.filter(row => row.section !== section).concat(entries);
        }));
        group.append(item);
      });
      editor.append(group);
    }
  }

  return refresh;
}
