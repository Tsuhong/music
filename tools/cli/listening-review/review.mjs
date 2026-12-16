const form = document.querySelector('form');
const fieldset = form.querySelector('fieldset');
const queue = document.querySelector('#queue');
const save = form.querySelector('button');
const status = document.querySelector('#status');
const editable = [];

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function report(message, error = false) {
  status.textContent = message;
  status.toggleAttribute('data-error', error);
}

function field(cell, name, available, value, album) {
  if (!available) {
    cell.textContent = value;
    return null;
  }
  const input = element('input');
  input.name = name;
  input.autocomplete = 'off';
  if (name === 'rating') {
    input.type = 'number';
    input.min = '0';
    input.max = '10';
    input.step = 'any';
    input.setAttribute('aria-label', album + ' 個人評分');
  } else {
    input.placeholder = 'YYYY-MM-DD';
    input.setAttribute('aria-label', album + ' 聆聽日期');
  }
  cell.append(input);
  return input;
}

function section(id, title, rows) {
  document.querySelector('#' + id + '-count').textContent = rows.length;
  const group = element('section');
  group.id = id;
  group.setAttribute('aria-labelledby', id + '-title');
  const heading = element('h2', title);
  heading.id = id + '-title';
  group.append(heading);
  if (!rows.length) {
    group.append(element('p', id === 'incomplete' ? '所有聆聽記錄都有評分和日期。' : '每張專輯與唱片已有聆聽記錄。'));
    return group;
  }

  const wrap = element('div');
  wrap.className = 'table-scroll';
  const table = element('table');
  table.setAttribute('aria-labelledby', heading.id);
  const header = table.createTHead().insertRow();
  for (const name of [id === 'unlogged' ? '專輯／唱片' : '聆聽對象', '個人評分', '聆聽日期']) {
    const th = element('th', name);
    th.scope = 'col';
    header.append(th);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    const label = element('th', row.title);
    label.scope = 'row';
    const info = [row.type, row.artist, row.year, row.id].filter(Boolean).join(' · ');
    if (info) {
      const detail = element('span', info);
      detail.className = 'album-info';
      label.append(detail);
    }
    tr.append(label);
    const name = [row.artist, row.title, row.id].filter(Boolean).join(' — ');
    const isNew = id === 'unlogged';
    const rating = field(tr.insertCell(), 'rating', isNew || row.rating === null, row.rating, name);
    const listenedOn = field(tr.insertCell(), 'listenedOn', isNew || row.listenedOn === null, row.listenedOn, name);
    editable.push({ albumId: row.albumId, target: row.target, id: row.id ?? null, rating, listenedOn });
  }
  wrap.append(table);
  group.append(wrap);
  return group;
}

function render({ incomplete, unlogged }) {
  editable.length = 0;
  queue.replaceChildren(
    section('incomplete', '待補記錄', incomplete),
    section('unlogged', '暫無聆聽記錄的專輯與唱片', unlogged)
  );
  save.disabled = true;
}

function batch() {
  return editable.flatMap(({ albumId, target, id, rating, listenedOn }) => {
    const edits = {};
    if (rating?.value) edits.rating = rating.valueAsNumber;
    if (listenedOn?.value.trim()) edits.listenedOn = listenedOn.value.trim();
    return Object.keys(edits).length ? [{ albumId, target, id, ...edits }] : [];
  });
}

async function request(options) {
  const response = await fetch('./data', options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

form.addEventListener('input', () => {
  save.disabled = !editable.some(({ rating, listenedOn }) => rating?.value || listenedOn?.value.trim());
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const entries = batch();
  if (!entries.length || fieldset.disabled) return;
  fieldset.disabled = true;
  save.disabled = true;
  report('正在儲存…');
  try {
    const result = await request({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entries)
    });
    render(result);
    report('已儲存 ' + result.saved + ' 筆聆聽記錄。');
  } catch (error) {
    report('儲存失敗。' + error.message, true);
    save.disabled = false;
  } finally {
    fieldset.disabled = false;
  }
});

try {
  render(await request());
  report('');
} catch (error) {
  report('無法讀取曲庫。' + error.message, true);
}
