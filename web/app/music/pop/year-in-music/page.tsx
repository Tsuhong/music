import type { Metadata } from 'next';
import YearInMusic from '@/components/pop/year-in-music';
import PopNavigation from '@/components/pop/pop-navigation';
import { quarters } from '@/lib/editorial';
import '@/styles/editorial.css';

export const metadata: Metadata = { title: '年度唱片報告', description: '按實際聆聽日期回顧唱片。' };

export default function YearInMusicPage() {
  return <>
    <div className="popNavBar"><PopNavigation current={9} /></div>
    <YearInMusic issues={quarters()} />
  </>;
}
