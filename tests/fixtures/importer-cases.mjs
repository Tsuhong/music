import { readFileSync } from 'node:fs';

const fixture = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const douban = fixture('douban.html');
const simple = fixture('rym-no-rating.html');
const rich = fixture('rym-rich.html');
const embedded = simple.match(/data:image\/png;base64,([^"]+)/)[1];
const encodedImage = [...Buffer.from(embedded, 'base64')]
  .map(byte => '%' + byte.toString(16).padStart(2, '0')).join('');

const input = (id, source, name, content, personal = false) => ({ id, source, files: [{ name, content }], personal });

export const cases = [
  input('douban-html', 'douban', 'douban.html', douban),
  input('douban-html-bom-entities', 'douban', 'export.htm', '\uFEFF' + douban
    .replace('Synthetic Release', '專輯 &amp; &#9733;').replace('Mock Artist', '藝人&nbsp; &amp; 客席')
    .replace('2024.02.29<br>8.5', '2024.02.29<br>８.５<br>甲 &lt; 乙\n換行')),
  input('douban-html-comment-fallback', 'douban', 'fallback.html', `<article class="subject-item">
    <h2><a href="/subject/1234/"><img alt="封面標題"></a></h2>
    <div data-artist="示例藝人"></div><div class="info"><ul>
    <li><span class="date">2025-01-02</span></li><li>2024/02/29<br>7.5<br>備註</li></ul></div></article>`),
  input('douban-html-empty', 'douban', 'empty.html', '<h1>No exports</h1>'),
  input('douban-html-record-error', 'douban', 'bad.html', douban.replace('music.douban.com', 'example.test')),
  input('douban-csv-bom-multiline', 'douban', 'export.csv',
    '\uFEFFdoubanId,title,artist,reviewId,review,stars\r\n1234,"唱片, ""甲""",藝人,entry-a,"2024.02.29\r\n8.5\r\n私有備註",4\r\n\r\n' +
    '1235,Second,,,9.5,3,ignored\n1236,Third\r1237,Fourth,,entry-d,"2026.02.30\r\n9",5\r\n'),
  input('douban-csv-record-error', 'douban', 'bad.csv',
    'doubanId,title,review\nabc,Invalid,4\n1234,Valid,0\n1235,,8\n'),
  input('douban-csv-unclosed-quote', 'douban', 'partial.csv', 'doubanId,title,review\r\n1234,Album,"2024.02.29\r\n7.5'),
  input('douban-csv-text-after-quote', 'douban', 'partial.csv',
    'doubanId,title,review\r\n1234,"a"b,8.5\r\n1235,"""a""b",7\r\n'),
  input('douban-csv-field-limit', 'douban', 'long.csv', 'doubanId,title\n1234,' + 'x'.repeat(131073)),
  input('douban-json-bom', 'douban', 'douban.json', '\uFEFF' + fixture('douban.json')),
  input('rym-no-rating', 'rym', 'release.html', simple, true),
  input('rym-rich-personal-opt-in', 'rym', 'rich.html', rich, true),
  input('rym-rich-personal-opt-out', 'rym', 'rich.htm', rich),
  input('rym-utf8-bom', 'rym', 'bom.html', '\uFEFF' + simple),
  input('rym-bom-before-head-metadata', 'rym', 'rich-bom.html', '\uFEFF' + rich),
  input('rym-half-star-class', 'rym', 'star.html', rich.replace('<span id=rating_num_l_456123>4.5</span>',
    '<span id="rating_stars_l_456123" class="foo star-7m"></span>'), true),
  input('rym-pct-cover', 'rym', 'cover.html', simple.replace('data:image/png;base64,' + embedded, 'data:image/png,' + encodedImage)),
  input('rym-bad-cover', 'rym', 'cover.html', simple.replace(embedded, 'aW52YWxpZA==')),
  input('rym-invalid-cover-padding', 'rym', 'cover.html', simple.replace(embedded, embedded.slice(0, -1))),
  input('rym-remote-cover', 'rym', 'cover.html', simple.replace('data:image/png;base64,' + embedded, 'https://example.test/cover.png')),
  input('rym-not-found', 'rym', 'missing.html', '<title>404 Not Found</title>'),
  input('rym-challenge', 'rym', 'challenge.html', '<title>Just a moment</title>'),
  input('rym-missing-container', 'rym', 'broken.html', '<h1>Unrelated document'),
  input('rym-missing-id', 'rym', 'no-id.html', simple.replace('coverart_987654321', 'coverart')),
  input('rym-invalid-score', 'rym', 'bad-score.html', simple.replace('3.75', '5.25')),
  input('rym-wrong-canonical', 'rym', 'bad-canonical.html', rich.replace('<span itemprop=ratingValue>',
    '<meta itemprop=url content="https://example.test/release/album/a/b/"><span itemprop=ratingValue>')),
  input('rym-missing-optional-fields', 'rym', 'minimal.html',
    '<div class="release_page" data-album_id="1234"><h1 class=album_title>Only title</h1></div>'),
];
