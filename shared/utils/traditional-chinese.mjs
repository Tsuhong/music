import { Converter } from 'opencc-js/cn2t';

const toHongKong = Converter({ from: 'cn', to: 'hk' });
const verbatim = /((?:https?:\/\/|mailto:)[^\s<>《》「」“”]+|《[^》]*》|〈[^〉]*〉|「[^」]*」|『[^』]*』|“[^”]*”|[^\s\p{P}]*[\p{Script=Hiragana}\p{Script=Katakana}][^\s\p{P}]*)/gu;

export function traditionalChinese(text) {
  if (!text || !/\p{Script=Han}/u.test(text)) return text;
  // Keep explicitly quoted names and excerpts, URLs and Japanese words verbatim.
  return text.split(verbatim).map((part, index) => index % 2 ? part : toHongKong(part)
    .replaceAll('搜索', '搜尋')
    .replaceAll('加載', '載入')
    .replaceAll('信息', '資訊')).join('');
}
