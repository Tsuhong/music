(function () {
  const STORAGE_KEY = 'rym-relation-similarity-v2';
  const tagDistance = key => (a, b) => {
    const left = new Set(a[key] || []), right = new Set(b[key] || []);
    if (!left.size && !right.size) return null;
    const intersection = [...left].filter(value => right.has(value)).length;
    return 1 - intersection / new Set([...left, ...right]).size;
  };
  const metrics = [
    { key: 'genres', group: 'music', label: '流派類型', weight: 4, hint: '核心維度；按流派標籤的 Jaccard 重合度比較', albumDistance: tagDistance('genres') },
    { key: 'descriptors', group: 'music', label: '音樂描述', weight: 2.2, hint: '按情緒、質感與主題標籤的 Jaccard 重合度比較', albumDistance: tagDistance('descriptors') },
    { key: 'year', group: 'music', label: '發行年份', weight: .25, hint: '輔助維度；相差 60 年視為最遠', distance: (a, b) => Math.min(1, Math.abs(a - b) / 60) },
    { key: 'userRating', group: 'music', label: '個人評分', weight: .3, hint: '弱輔助維度；按 10 分制歸一', distance: (a, b) => Math.min(1, Math.abs(a - b) / 10) },
    { key: 'communityRating', group: 'music', label: 'RYM 評分', weight: .15, hint: '弱輔助維度；按 10 分制歸一', distance: (a, b) => Math.min(1, Math.abs(a - b) / 10) },
    { key: 'duration', group: 'music', label: '專輯時長', weight: .25, hint: '輔助維度；使用對數比例距離', distance: (a, b) => Math.min(1, Math.abs(Math.log2(a / b)) / 3) },
    { key: 'brightness', group: 'cover', label: '亮度', weight: 1.6, hint: '顯著視覺維度；0–100 線性距離' },
    { key: 'contrast', group: 'cover', label: '對比度', weight: 1.1, hint: '較顯著視覺維度；0–100 線性距離' },
    { key: 'saturation', group: 'cover', label: '飽和度', weight: 1.6, hint: '顯著視覺維度；0–100 線性距離' },
    { key: 'detail', group: 'cover', label: '細節密度', weight: .2, defaultEnabled: false, hint: '感知較弱，默認不參與計算' },
    { key: 'entropy', group: 'cover', label: '視覺複雜度', weight: .55, hint: '弱輔助維度；只提供少量影響' },
    { key: 'warmth', group: 'cover', label: '色温', weight: 1.1, hint: '較顯著冷暖連續軸' },
    { key: 'colorfulness', group: 'cover', label: '色彩豐富度', weight: 1.2, hint: '較顯著視覺維度' },
    { key: 'symmetry', group: 'cover', label: '構圖對稱度', weight: .35, hint: '弱輔助維度' },
    { key: 'darkRatio', group: 'cover', label: '暗色佔比', weight: .8, hint: '中等視覺維度；按面積比例比較' },
    { key: 'lightRatio', group: 'cover', label: '亮色佔比', weight: .8, hint: '中等視覺維度；按面積比例比較' },
    { key: 'hue', group: 'cover', label: '主色相', weight: 1.8, hint: '顯著視覺維度；環形距離使 0° 與 360° 相鄰', distance: (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) / 180 },
    { key: 'hueDiversity', group: 'cover', label: '色相多樣性', weight: .45, hint: '弱輔助維度；按離散等級歸一', distance: (a, b) => Math.min(1, Math.abs(a - b) / 12) }
  ];
  const defaults = { balance: 50, enabled: Object.fromEntries(metrics.map(metric => [metric.key, metric.defaultEnabled !== false])) };
  let settings = defaults;
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && typeof saved === 'object') settings = { balance: Number.isFinite(saved.balance) ? Math.max(0, Math.min(100, saved.balance)) : 50, enabled: { ...defaults.enabled, ...(saved.enabled || {}) } };
  } catch {}
  function metricDistance(metric, a, b) {
    if (!Number.isFinite(a) || !Number.isFinite(b) || metric.key === 'duration' && (a <= 0 || b <= 0)) return null;
    return metric.distance ? metric.distance(a, b) : Math.min(1, Math.abs(a - b) / 100);
  }
  function components(a, b) {
    return metrics.filter(metric => settings.enabled[metric.key]).map(metric => {
      const value = metric.albumDistance ? metric.albumDistance(a, b) : metricDistance(metric, a.scores?.[metric.key], b.scores?.[metric.key]);
      return value === null ? null : { ...metric, distance: value };
    }).filter(Boolean);
  }
  function distance(a, b) {
    const values = components(a, b), music = values.filter(item => item.group === 'music'), cover = values.filter(item => item.group === 'cover');
    if (!music.length && !cover.length) return Infinity;
    const meanSquare = items => items.reduce((sum, item) => sum + item.distance ** 2 * item.weight, 0) / items.reduce((sum, item) => sum + item.weight, 0);
    let coverWeight = settings.balance / 100, musicWeight = 1 - coverWeight;
    if (!music.length) { musicWeight = 0; coverWeight = 1; }
    if (!cover.length) { coverWeight = 0; musicWeight = 1; }
    const totalWeight = musicWeight + coverWeight;
    return Math.sqrt(((music.length ? meanSquare(music) * musicWeight : 0) + (cover.length ? meanSquare(cover) * coverWeight : 0)) / totalWeight) * 100;
  }
  function closest(a, b, limit = 2) {
    const values = components(a, b), hasMusic = values.some(item => item.group === 'music'), hasCover = values.some(item => item.group === 'cover');
    const eligible = values.filter(item => {
      if (!hasMusic) return item.group === 'cover';
      if (!hasCover) return item.group === 'music';
      return item.group === 'music' ? settings.balance < 100 : settings.balance > 0;
    });
    const groupWeight = item => item.group === 'music' ? (100 - settings.balance) / 100 : settings.balance / 100;
    return eligible.sort((x, y) => (1 - y.distance) * y.weight * groupWeight(y) - (1 - x.distance) * x.weight * groupWeight(x)).slice(0, limit);
  }
  function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); }
  function bind(onChange) {
    const actions = document.querySelector('.header-actions');
    if (!actions || document.querySelector('#similaritySettingsButton')) return;
    const button = document.createElement('button');
    button.id = 'similaritySettingsButton'; button.className = 'similarity-settings-button'; button.type = 'button'; button.setAttribute('aria-expanded', 'false'); button.setAttribute('aria-controls', 'similaritySettingsPanel'); button.textContent = '相似度'; actions.prepend(button);
    const panel = document.createElement('section');
    panel.id = 'similaritySettingsPanel'; panel.className = 'similarity-settings-panel'; panel.hidden = true;
    panel.innerHTML = `<div class="similarity-settings-head"><div><b>相似度計算</b><span>選擇參與空間重排的維度</span></div><button type="button" data-close aria-label="關閉">×</button></div><div class="balance-control"><div><b>音樂屬性</b><span data-balance-label></span><b>封面屬性</b></div><input type="range" min="0" max="100" step="1" value="${settings.balance}" aria-label="音樂屬性與封面屬性權重"></div><div class="balance-presets"><button type="button" data-balance="15">偏音樂</button><button type="button" data-balance="50">均衡</button><button type="button" data-balance="85">偏封面</button></div><div class="metric-groups">${['music', 'cover'].map(group => `<fieldset><legend>${group === 'music' ? '音樂屬性' : '封面屬性'}</legend>${metrics.filter(metric => metric.group === group).map(metric => `<label title="${metric.hint}"><input type="checkbox" data-metric="${metric.key}" ${settings.enabled[metric.key] ? 'checked' : ''}><span><b>${metric.label}<i>權重 ${metric.weight}</i></b><small>${metric.hint}</small></span></label>`).join('')}</fieldset>`).join('')}</div>`;
    document.body.appendChild(panel);
    const range = panel.querySelector('input[type="range"]'), balanceLabel = panel.querySelector('[data-balance-label]');
    let changeTimer;
    const renderBalance = () => { balanceLabel.textContent = `${100 - settings.balance} : ${settings.balance}`; range.style.setProperty('--balance', `${settings.balance}%`); };
    const changed = () => { save(); clearTimeout(changeTimer); changeTimer = setTimeout(onChange, 90); };
    const setBalance = value => { settings.balance = Number(value); range.value = String(settings.balance); renderBalance(); changed(); };
    renderBalance();
    range.addEventListener('input', () => setBalance(range.value));
    panel.querySelectorAll('[data-balance]').forEach(preset => preset.addEventListener('click', () => setBalance(preset.dataset.balance)));
    panel.querySelectorAll('[data-metric]').forEach(input => input.addEventListener('change', () => {
      if (!panel.querySelectorAll('[data-metric]:checked').length) { input.checked = true; return; }
      settings.enabled[input.dataset.metric] = input.checked; changed();
    }));
    const setOpen = open => { panel.hidden = !open; button.setAttribute('aria-expanded', String(open)); };
    button.addEventListener('click', event => { event.stopPropagation(); setOpen(panel.hidden); });
    panel.querySelector('[data-close]').addEventListener('click', () => setOpen(false));
    document.addEventListener('click', event => { if (!panel.hidden && !panel.contains(event.target) && event.target !== button) setOpen(false); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.hidden) { event.stopImmediatePropagation(); setOpen(false); } }, true);
  }
  window.RelationSimilarity = { metrics, distance, closest, bind };
})();
