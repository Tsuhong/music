export const labels = {
  'pop/albums': '现代音乐 · 专辑', 'pop/listening': '现代音乐 · 聆听',
  'pop/community': '现代音乐 · 社群资料', 'classical/composers': '古典 · 作曲家',
  'classical/works': '古典 · 作品', 'classical/recordings': '古典 · 录音',
  'classical/releases': '古典 · 唱片', 'classical/listening': '古典 · 聆听',
  title: '标题', artist: '艺术家', year: '年份', releaseDate: '发行日期', releaseType: '发行类型',
  language: '语言', durationSeconds: '时长（秒）', trackCount: '曲目数', avgTrackSeconds: '平均曲长（秒）',
  tracks: '曲目（JSON）', douban: '豆瓣', rym: 'RYM', listenedOn: '实际聆听日期', rating: '评分',
  alternateRating: '附加评分', comment: '公开评论', publicComment: '确认评论可以公开', source: '来源',
  needsReview: '待补录字段', albumId: '关联专辑', ratingCount: '评分人数', ranks: '排名（JSON）',
  genres: '流派', descriptors: '描述词', updatedAt: '最近成功更新时间（UTC）',
  name: '姓名', born: '出生年份', died: '逝世年份', notes: '公开备注', composerId: '作曲家',
  catalogNumber: '目录号', form: '体裁', workIds: '作品', performers: '演奏者', conductor: '指挥',
  ensemble: '乐团', recordedOn: '录制日期', recordingIds: '录音', label: '厂牌', releasedOn: '发行日期',
  target: '聆听对象', 'pop/style-moments': '现代音乐 · 风格标注',
  targetId: '自动标注 ID', startsOn: '开始日期', endsOn: '结束日期（含当天）',
  note: '公开标注文案', categories: '相关流派（每行一个）', albumIds: '代表专辑', hidden: '隐藏标注'
};

export function element(tag, text, options = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return Object.assign(node, options);
}

export const option = (value, label = value) => element('option', label, { value });
export const display = (row, table, data) => {
  if (table === 'pop/style-moments') return (row.title ?? row.targetId) + (row.hidden ? ' · 已隐藏' : '');
  if (row.name || row.title) return row.name ?? row.title;
  const kind = table.startsWith('pop/') ? 'pop/albums' : 'classical/' + row.target?.kind;
  const target = data[kind]?.find(entry => entry.id === (row.albumId ?? row.target?.id));
  return [target?.title ?? row.id, row.listenedOn, row.source].filter(Boolean).join(' · ');
};

const labelled = (label, control) => {
  const node = element('label', label);
  node.append(control);
  return node;
};
const input = (type, value) => element('input', undefined, { type, value: value ?? '' });
const list = value => element('textarea', undefined, { value: (value ?? []).join('\n') });
const select = (pairs, value, multiple = false) => {
  const node = element('select', undefined, { multiple });
  for (const [key, text] of pairs) {
    const choice = option(key, text);
    choice.selected = multiple ? value.includes(key) : key === value;
    node.append(choice);
  }
  return node;
};

const refs = { albumId: 'pop/albums', albumIds: 'pop/albums', composerId: 'classical/composers', workIds: 'classical/works', recordingIds: 'classical/recordings' };
const numeric = new Set(['year', 'durationSeconds', 'avgTrackSeconds', 'trackCount', 'ratingCount', 'born', 'died']);
const dates = new Set(['listenedOn', 'recordedOn', 'releasedOn', 'startsOn', 'endsOn']);
const platform = new Set(['douban', 'rym']);
const requiredText = new Set(['title', 'name']);
const hiddenListening = new Set(['sourceKey', 'source']);

export function editForm(table, baseline, state, initialValues) {
  const row = baseline ?? { ...state.fields[table], ...initialValues };
  const grid = element('div', undefined, { className: 'edit-fields' });
  const form = element('form');
  const readers = [];
  const unlock = [];
  const choices = kind => state.data[kind].map(entry => [entry.id, display(entry, kind, state.data)]);
  for (const [key, initial] of Object.entries(row)) {
    if (['id', 'locks', 'fieldSources'].includes(key) || table.endsWith('/listening') && hiddenListening.has(key)) continue;
    const value = initial ?? state.fields[table][key];
    const wrapper = element('fieldset');
    wrapper.append(element('legend', labels[key] ?? key));
    let read;
    if (key === 'targetId') {
      wrapper.append(element('small', value ?? '手动标注'));
      read = () => value;
    } else if (refs[key]) {
      const multi = Array.isArray(value);
      const choice = select([...(multi ? [] : [['', '请选择']]), ...choices(refs[key])], value, multi);
      choice.setAttribute('aria-label', labels[key]);
      if (!multi) choice.required = true;
      wrapper.append(choice);
      read = () => multi ? [...choice.selectedOptions].map(node => node.value) : choice.value;
    } else if (key === 'target') {
      const kinds = ['works', 'recordings', 'releases'];
      const type = select(kinds.map(kind => [kind, labels['classical/' + kind]]), value?.kind ?? 'works');
      const record = element('select', undefined, { required: true });
      const setOptions = selected => {
        record.replaceChildren(option('', '请选择'), ...choices('classical/' + type.value).map(([id, name]) => option(id, name)));
        record.value = selected ?? '';
      };
      type.addEventListener('change', () => setOptions(''));
      setOptions(value?.id);
      wrapper.append(labelled('类别', type), labelled('记录', record));
      read = () => ({ kind: type.value, id: record.value });
    } else if (platform.has(key)) {
      const id = input('text', value?.id);
      const url = input('url', value?.url);
      id.pattern = '[0-9]{1,20}';
      wrapper.append(labelled('平台 ID', id), labelled('专辑链接', url));
      read = () => {
        if (value?.id === (id.value.trim() || null) && value?.url === (url.value.trim() || null)) return value;
        if (!id.value.trim() && !url.value.trim()) return null;
        const link = url.value.trim() ? new URL(url.value.trim()) : null;
        if (link) { link.search = ''; link.hash = ''; }
        return { id: id.value.trim() || null, url: link?.href ?? null };
      };
    } else if (['rating', 'alternateRating'].includes(key)) {
      const score = input('number', value?.value);
      score.min = '0'; score.max = '10'; score.step = 'any';
      wrapper.append(labelled('10 分制', score));
      if (value) wrapper.append(element('small', '原始 ' + value.original + ' / ' + value.scale + ' · ' + value.source));
      read = () => score.value === '' ? null : Number(score.value) === value?.value ? value :
        { value: Number(score.value), original: Number(score.value), scale: 10, source: 'manual' };
    } else if (key === 'publicComment' || key === 'hidden') {
      const checkbox = element('input', undefined, { type: 'checkbox', checked: value });
      wrapper.append(labelled(key === 'hidden' ? '在网站上隐藏' : '允许随正式数据发布', checkbox));
      read = () => checkbox.checked;
    } else if (key === 'source') {
      const choice = select(['manual', 'douban', 'rym'].map(source => [source, source]), value);
      choice.setAttribute('aria-label', '来源');
      wrapper.append(choice);
      read = () => choice.value;
    } else if (key === 'updatedAt') {
      wrapper.append(element('small', value ?? '尚未更新'));
    } else {
      const json = key === 'tracks' || key === 'ranks';
      const multi = Array.isArray(value);
      const kind = numeric.has(key) ? 'number' : dates.has(key) ? 'date' : 'text';
      const control = json ? element('textarea', undefined, { value: JSON.stringify(value, null, 2) }) :
        multi ? list(value) : ['comment', 'notes', 'note'].includes(key) ? element('textarea', undefined, { value: value ?? '' }) : input(kind, value);
      if (numeric.has(key)) { control.min = '0'; control.step = '1'; }
      if (table === 'pop/style-moments') control.required = !row.targetId && ['title', 'startsOn', 'endsOn'].includes(key);
      else if (requiredText.has(key)) control.required = true;
      control.setAttribute('aria-label', labels[key] ?? key);
      wrapper.append(control);
      read = () => {
        if (json) return JSON.parse(control.value || '[]');
        if (multi) return [...new Set(control.value.split(/\r?\n/).map(item => item.trim()).filter(Boolean))];
        return control.value.trim() ? numeric.has(key) ? Number(control.value) : control.value.trim() : null;
      };
    }
    if (read) readers.push([key, read]);
    if (row.fieldSources?.[key]) wrapper.append(element('small', '字段来源 · ' + row.fieldSources[key]));
    if (row.locks?.includes(key)) {
      const checkbox = element('input', undefined, { type: 'checkbox' });
      const field = labelled('解除人工锁定', checkbox);
      field.className = 'check';
      wrapper.append(field);
      unlock.push([key, checkbox]);
    }
    grid.append(wrapper);
  }
  const actions = element('div', undefined, { className: 'actions' });
  actions.append(element('button', '保存到本地', { type: 'submit' }));
  form.append(grid, actions);
  return { form, actions, values() {
    const record = baseline ? { id: baseline.id } : {};
    for (const [key, read] of readers) {
      const value = read();
      if (baseline || JSON.stringify(value) !== JSON.stringify(state.fields[table][key])) record[key] = value;
    }
    return { record, unlock: unlock.filter(([, checkbox]) => checkbox.checked).map(([key]) => key) };
  } };
}
