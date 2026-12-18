import Link from 'next/link';
import { quarters, reviews } from '@/lib/editorial';
import { quarterUrl, reviewUrl } from '@/lib/editorial-links';

export default function MusicHome() {
  const recent = reviews().sort((a, b) => b.publishedOn.localeCompare(a.publishedOn)).slice(0, 3);
  const latest = quarters()[0];
  return <main className="musicLanding">
    <header><h1 data-heading="hero">Tsuhong的個人音樂檔案</h1><p>唱片收藏、聆聽記錄與音樂圖譜。</p></header>
    <div className="musicSections">
      <section data-music-section="modern">
        <h2 data-heading="section"><Link href="/music/pop/">現代音樂</Link></h2>
        <p>瀏覽專輯、流派、評分和封面色彩。</p>
      </section>
      <section data-music-section="classical">
        <h2 data-heading="section"><Link href="/music/classical/">古典音樂</Link></h2>
        <p>按作曲家、作品、錄音和唱片查找聆聽記錄。</p>
      </section>
    </div>
    <div className="musicSections">
      <section data-music-section="editorial">
        <h2 data-heading="section"><Link href="/music/reviews/">音樂評論</Link></h2>
        {recent.length > 0 && <ul>{recent.map(row => <li key={row.slug}><Link href={reviewUrl(row.slug)}>{row.title}</Link></li>)}</ul>}
      </section>
      <section data-music-section="seasonal">
        <h2 data-heading="section"><Link href="/music/quarterly/">季度推介</Link></h2>
        {latest && <p><Link href={quarterUrl(latest.id)}>{latest.title}{latest.theme ? ' · ' + latest.theme : ''}</Link></p>}
      </section>
    </div>
  </main>;
}
