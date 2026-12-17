'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import CoverImage from '@/components/common/cover-image';
import { chartColor } from '@/lib/chart-theme';
import { quarterUrl } from '@/lib/editorial-links';
import type { IssueSummary } from '@/lib/editorial';
import type { Album } from './album';
import AlbumDetail from './album-detail';
import './year-in-music.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const count = (items:string[]) => Object.entries(items.reduce((m, x) => ((m[x] = (m[x] || 0) + 1), m), {} as Record<string,number>)).sort((a,b)=>b[1]-a[1]);
const average = (xs:number[]) => xs.length ? xs.reduce((a,b)=>a+b,0) / xs.length : null;
const yearsFor = (albums: Album[]) => [...new Set(albums.flatMap(album =>
  (album.listening ?? []).flatMap(event => event.listenedOn ? [Number(event.listenedOn.slice(0, 4))] : [])
))].sort((a, b) => b - a);
const cover = (a:Album) => a.cover.startsWith('/') ? `${basePath}${a.cover}` : a.cover;
const accent = (a:Album) => a.visual.accent ?? a.visual.dominant;

export default function YearInMusic({ issues = [] }: { issues?: IssueSummary[] }){
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [all,setAll] = useState<Album[]>([]), [year,setYear] = useState(new Date().getFullYear()), [focus,setFocus] = useState<Album|null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${basePath}/data/albums.json`, { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    }).then((data: Album[]) => {
      setAll(data);
      const years = yearsFor(data);
      const current = new Date().getFullYear();
      setYear(years.includes(current) ? current : years[0] ?? current);
      setLoaded(true);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);
  const years = useMemo(() => yearsFor(all), [all]);
  const data = useMemo(() => all.flatMap(album => {
    const listening = (album.listening ?? []).filter(event => Number(event.listenedOn?.slice(0, 4)) === year);
    if (!listening.length) return [];
    const rated = listening.filter(event => event.rating !== null).sort((a, b) =>
      (b.listenedOn ?? '').localeCompare(a.listenedOn ?? '') || Number(b.manualRating) - Number(a.manualRating) || a.id.localeCompare(b.id));
    return [{ ...album, listening, userRating: rated[0]?.rating ?? null }];
  }), [all, year]);
  const ranked = useMemo(() => [...data].sort((a,b) => (b.userRating ?? -1) - (a.userRating ?? -1) ||
    (b.communityRating ?? -1) - (a.communityRating ?? -1) || a.title.localeCompare(b.title)), [data]);
  const genres=useMemo(()=>count(data.flatMap(a=>a.genres)),[data]);
  const moods=useMemo(()=>count(data.flatMap(a=>a.descriptors)).slice(0,16),[data]);
  const languages=useMemo(()=>count(data.flatMap(a=>a.language?a.language.split(',').map(x=>x.trim()):['無語言資訊'])).slice(0,6),[data]);
  const months=useMemo(()=>Array.from({length:12},(_,i)=>data.flatMap(album => album.listening.filter(event => Number(event.listenedOn?.slice(5, 7)) === i + 1).map(event => ({ album, event })))),[data]);
  const colorSorted=useMemo(()=>data.filter(a=>a.hasCover !== false).sort((a,b)=>accent(a).h-accent(b).h),[data]);
  const totalMinutes=Math.round(data.reduce((s,a)=>s+(a.durationSeconds||0),0)/60);
  const avgRating=average(data.flatMap(a=>a.userRating !== null ? [a.userRating] : []));
  const best=ranked[0];
  const hidden=[...data].filter(a=>a.communityRating != null && a.ratingCount != null && a.ratingCount < 500).sort((a,b)=>(b.communityRating||0)-(a.communityRating||0)).slice(0,6);
  const yi=years.indexOf(year), previous=years[yi+1], next=years[yi-1];
  useEffect(()=>{
    if (!data.length || !window.location.hash) return;
    const id=window.location.hash.slice(1);
    requestAnimationFrame(()=>document.getElementById(id)?.scrollIntoView({block:'start'}));
  },[data.length]);
  const seasons = issues.filter(issue => issue.year === year);
  const editorial = seasons.length > 0 && <section className="yearEditorial">
    <h2 data-heading="section">{year} 年季度推介</h2>
    <ul>{seasons.map(issue => <li key={issue.id}><Link href={quarterUrl(issue.id)}>{issue.title}{issue.theme ? ' · ' + issue.theme : ''}</Link></li>)}</ul>
  </section>;
  if (!data.length) return <main className="musicLanding" data-music-section="modern">
    <Link href="/music/pop/">← 返回現代音樂圖譜</Link>
    <h1 data-heading="secondary">年度唱片報告</h1>
    <p role="status">{error ? '年度數據暫時無法載入。' : loaded ? '還沒有記錄實際聆聽日期的專輯。' : '正在讀取聆聽記錄…'}</p>
    {loaded && editorial}
  </main>;
  return <main className="yearReport" data-music-section="modern">
    <header className="yrTop"><Link className="backAtlas" href="/music/pop/">← 返回主圖譜</Link><span>{data.length} 張專輯</span></header>
    <div className="bottomDock yearControl" role="group" aria-label="切換年度報告"><button disabled={!previous} onClick={()=>previous&&setYear(previous)} aria-label={previous?`切換到 ${previous} 年`:'沒有更早年份'}>←</button><label><span>年度報告</span><select value={year} onChange={e=>setYear(+e.target.value)} aria-label="選擇年份">{years.map(y=><option key={y}>{y}</option>)}</select></label><button disabled={!next} onClick={()=>next&&setYear(next)} aria-label={next?`切換到 ${next} 年`:'沒有更新年份'}>→</button></div>
    <div className="yrLayout">
      <nav className="yrToc" aria-labelledby="yrTocTitle">
        <p id="yrTocTitle">頁面目錄</p>
        <ul>
          <li><a href="#highlights">年度精選</a></li>
          <li><a href="#genres">聲音版圖</a></li>
          <li><a href="#calendar">聆聽節奏</a></li>
          <li><a href="#colors">封面色譜</a></li>
        </ul>
      </nav>
      <div className="yrContent">
        <section className="yrHero">
          <p className="yrKicker">THE YEAR IN ALBUMS · 年度唱片報告</p>
          <h1 data-heading="secondary"><span lang="en">{year}</span><em>聽見這一年</em></h1>
          <div className="heroStatement"><p>把這一年的聆聽記錄摺疊成一張聲音地圖：從最受好評的唱片，到流派的潮汐、月份的節拍與封面的集體色彩。</p><a href="#highlights">開始回顧 ↓</a></div>
          <div className="heroStats"><div><strong>{data.length}</strong><span>張專輯</span></div><div><strong>{genres.length}</strong><span>種流派</span></div><div><strong>{totalMinutes.toLocaleString()}</strong><span>分鐘音樂</span></div><div><strong>{avgRating?.toFixed(2) ?? '—'}</strong><span>平均個人評分 / 10</span></div></div>
          <div className="heroCovers" data-ambient-year="">{ranked.slice(0,16).map(a=><button onClick={()=>setFocus(a)} key={a.id}><CoverImage src={cover(a)} alt={a.title}/></button>)}</div>
          <div className="heroSignals"><small>YEAR AT A GLANCE</small><div><span>年度主導流派<b>{genres[0]?.[0]??'—'}</b></span><span>聆聽高峯<b>{String(months.findIndex(x=>x.length===Math.max(...months.map(m=>m.length)))+1).padStart(2,'0')} 月</b></span><span>年度最高分<b>{best?.userRating?.toFixed(2)??'—'} · {best?.title??'—'}</b></span></div></div>
          <div className="heroPulse"><small>LISTENING PULSE / 年度聆聽節奏</small><div>{months.map((list,i)=><span key={i}><i style={{height:`${18+list.length*6}px`}}/><b>{String(i+1).padStart(2,'0')}</b><em>{list.length}</em></span>)}</div></div>
        </section>

        <section id="highlights" className="yrSection highlights"><div className="sectionIntro"><h2 data-heading="section">這一年的<br/><i>關鍵唱片</i></h2><p>按本年度最新個人評分排序，同分時參考社群評分。點擊封面可打開專輯檔案。</p></div><div className="podium">{ranked.slice(0,12).map((a,i)=><button onClick={()=>setFocus(a)} key={a.id} className={i===0?'winner':''}><span>#{i+1}</span><CoverImage src={cover(a)} alt=""/><strong>{a.title}</strong><small>{a.artist}</small><em>{a.userRating?.toFixed(2)??'—'}</em></button>)}</div></section>

        <section id="genres" className="yrSection genreStory"><div className="sectionIntro light"><h2 data-heading="section">聲音版圖</h2><p>{year} 年的流派不是一份榜單，而是一組彼此重疊的大陸。</p></div><div className="genreBars">{genres.slice(0,12).map(([g,n],i)=><div key={g}><span>{String(i+1).padStart(2,'0')}</span><b>{g}</b><i><u style={{background:chartColor(g),width:`${Number(n)/Number(genres[0]?.[1]||1)*100}%`}}/></i><em>{n}</em></div>)}</div><div className="moodCloud"><span>年度氣質</span>{moods.map(([m,n])=><b key={m}>{m}<sup>{n}</sup></b>)}</div></section>

        <section id="calendar" className="yrSection calendarStory"><div className="sectionIntro"><h2 data-heading="section">十二個月，<br/>十二種節拍</h2><p>按實際聆聽日期分組。每個方塊代表一次聆聽。</p></div><div className="monthChart">{months.map((list,i)=><div key={i} className={list.length===Math.max(...months.map(x=>x.length))?'peak':''}><header><b>{String(i+1).padStart(2,'0')}</b><span>{list.length} 張</span></header><div>{list.map(({album, event})=><button key={event.id} onClick={()=>setFocus(album)} aria-label={album.title}/>)}</div><small>{['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][i]}</small></div>)}</div></section>

        <section id="colors" className="yrSection colorStory"><div className="sectionIntro"><h2 data-heading="section">這一年，<br/><i>是什麼顏色？</i></h2><p>依據每張封面的強調色相排序，生成屬於 {year} 的唱片色譜。每張封面右下角的圓點是從該封面提取出的強調色。</p></div><div className="spectrum">{colorSorted.map(a=><button key={a.id} onClick={()=>setFocus(a)} style={{background:accent(a).hex,flexGrow:1+Math.round(a.visual.colorfulness/25)}} aria-label={a.title}/>)}</div><div className="colorCovers">{colorSorted.map(a=><button key={a.id} onClick={()=>setFocus(a)} style={{'--c':accent(a).hex} as React.CSSProperties}><CoverImage src={cover(a)} alt=""/><span>{a.title}</span><i/></button>)}</div></section>

        <section className="yrSection discovery"><div><h2 data-heading="section">被低估的<br/>隱藏寶石</h2><p>評分人數少於 500，卻在小範圍聽眾中獲得高分的唱片。</p></div><div>{hidden.map(a=><button key={a.id} onClick={()=>setFocus(a)}><CoverImage src={cover(a)} alt=""/><span><b>{a.title}</b><small>{a.artist}</small></span><em>{a.communityRating?.toFixed(2)}</em></button>)}</div><aside><b>語言切面</b>{languages.map(([l,n])=><p key={l}><span>{l}</span><i style={{width:`${Number(n)/data.length*100}%`}}/><em>{n}</em></p>)}</aside></section>
        {editorial}
      </div>
    </div>
    <footer><span>{year} 年度唱片報告 · 基於收藏數據生成</span><Link href="/music/pop/">← 返回音樂數據圖譜</Link></footer>
    {focus&&<AlbumDetail a={{...focus,cover:cover(focus)}} close={()=>setFocus(null)}/>}
  </main>;
}
