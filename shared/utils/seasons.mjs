export const seasonNames = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };
const starts = { spring: '03-01', summer: '06-01', autumn: '09-01', winter: '12-01' };
const yearText = year => String(year).padStart(4, '0');

export function seasonInfo(id) {
  const match = typeof id === 'string' && /^(\d{4})-(spring|summer|autumn|winter)$/.exec(id);
  if (!match || Number(match[1]) === 0) return null;
  const [, startYear, season] = match;
  const year = Number(startYear);
  const winter = season === 'winter';
  const endYear = winter ? year + 1 : year;
  const leap = endYear % 4 === 0 && (endYear % 100 !== 0 || endYear % 400 === 0);
  const end = { spring: '05-31', summer: '08-31', autumn: '11-30', winter: leap ? '02-29' : '02-28' };
  const startMonth = Number(starts[season].slice(0, 2));
  const endMonth = Number(end[season].slice(0, 2));
  return {
    id, year, season, title: year + ' ' + seasonNames[season],
    startsOn: startYear + '-' + starts[season], endsOn: yearText(endYear) + '-' + end[season],
    months: year + ' 年 ' + startMonth + ' 月—' + (winter ? endYear + ' 年 ' : '') + endMonth + ' 月'
  };
}

export function seasonForDate(date) {
  const parts = typeof date === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!parts) return null;
  const year = Number(parts[1]), month = Number(parts[2]), day = Number(parts[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (!year || !day || day > (days[month - 1] ?? 0)) return null;
  const season = month < 3 || month === 12 ? 'winter' : month < 6 ? 'spring' : month < 9 ? 'summer' : 'autumn';
  const id = yearText(year - Number(month < 3)) + '-' + season;
  return seasonInfo(id) ? id : null;
}

export function shanghaiDate(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return [yearText(parts.year), parts.month, parts.day].join('-');
}

export const currentSeason = now => seasonForDate(shanghaiDate(now));
export const compareSeasons = (a, b) => seasonInfo(b).startsOn.localeCompare(seasonInfo(a).startsOn);
