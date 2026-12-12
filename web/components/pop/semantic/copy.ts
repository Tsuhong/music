const zh = {
  title: '風格', search: '搜尋語義標籤', list: '全部標籤', free: '自由探索', combo: '組合探索',
  settings: '設定', controls: '星圖控制', fit: '全覽', full: '全屏', exitFull: '退出全屏', union: '並集',
  intersection: '交集', clear: '清空', density: '連線密度', strongest: '僅最強關聯', rich: '豐富關聯',
  color: '群落著色', labels: '顯示標籤名稱', clusters: '群落', allClusters: '查看全部群落',
  relayout: '重新佈局', restore: '恢復基礎佈局', direct: '直接關聯', second: '二階關聯', stepBack: '上一步',
  exitFocus: '退出中心視圖', total: '全部館藏', eligible: '目前符合條件', global: '全域篩選', globalTags: '語義',
  genre: '流派', globalQuery: '唱片／藝人', albums: '張唱片', noMatches: '沒有符合的語義標籤。',
  prev: '上一頁', next: '下一頁', close: '關閉', collapse: '收起', expand: '展開',
  focus: '以此語義為中心', add: '加入組合篩選', average: '個人平均評分',
  results: '組合結果', showResults: '查看結果', records: '相關唱片', related: '共同出現的風格', genres: '相關流派',
  multiGenre: '同一唱片可計入多個流派。', noAlbums: '目前沒有符合條件的唱片。', noRelated: '沒有共同出現的風格。',
  loading: '正在載入語義星圖…', failed: '無法載入語義星圖資料。請重新整理，或重新生成公開資料。', empty: '公開館藏還沒有語義標籤。',
  retry: '重新載入', noSelection: '尚未選擇標籤，顯示目前符合全域篩選的唱片。',
};
const en: typeof zh = {
  title: 'Descriptors', search: 'Search descriptors', list: 'All descriptors', free: 'Explore', combo: 'Combine',
  settings: 'Settings', controls: 'Map controls', fit: 'Fit', full: 'Fullscreen', exitFull: 'Exit fullscreen', union: 'Any',
  intersection: 'All', clear: 'Clear', density: 'Edge density', strongest: 'Strongest only', rich: 'More edges',
  color: 'Community colors', labels: 'Show labels', clusters: 'Communities', allClusters: 'View all communities',
  relayout: 'Rearrange', restore: 'Restore layout', direct: 'Direct links', second: 'Two hops', stepBack: 'Previous focus',
  exitFocus: 'Exit focus', total: 'Full collection', eligible: 'Matching filters', global: 'Global filters', globalTags: 'Descriptors',
  genre: 'Genres', globalQuery: 'Album / artist', albums: 'albums', noMatches: 'No matching descriptors.',
  prev: 'Previous page', next: 'Next page', close: 'Close', collapse: 'Collapse', expand: 'Expand',
  focus: 'Center on this descriptor', add: 'Add to combination', average: 'Average personal rating',
  results: 'Combined results', showResults: 'Show results', records: 'Related albums', related: 'Co-occurring descriptors', genres: 'Related genres',
  multiGenre: 'Albums can count toward multiple genres.', noAlbums: 'No albums match the current filters.', noRelated: 'No co-occurring descriptors.',
  loading: 'Loading the constellation…', failed: 'The graph data could not be loaded. Refresh or regenerate the public data.', empty: 'The public collection has no descriptors yet.',
  retry: 'Reload', noSelection: 'Select descriptors to narrow the albums that match the global filters.',
};
export const language = (english: boolean) => english ? en : zh;
export type Copy = typeof zh;

