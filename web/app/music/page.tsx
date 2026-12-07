import Link from 'next/link';

export default function MusicHome() {
  return <main className="musicLanding">
    <header><h1>音乐</h1><p>唱片收藏、聆听记录与音乐图谱。</p></header>
    <div className="musicSections">
      <section>
        <h2><Link href="/music/pop/">现代音乐</Link></h2>
        <p>浏览专辑、流派、评分和封面色彩。</p>
        <ul>
          <li><Link href="/music/pop/year-in-music/">年度唱片报告</Link></li>
          <li><Link href="/music/pop/relations/">专辑关系漫游</Link></li>
        </ul>
      </section>
      <section>
        <h2><Link href="/music/classical/">古典音乐</Link></h2>
        <p>按作曲家、作品、录音和唱片查找聆听记录。</p>
      </section>
    </div>
  </main>;
}
