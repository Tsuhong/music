import type { Metadata } from 'next';
import YearInMusic from '@/components/pop/year-in-music';

export const metadata: Metadata = { title: '年度唱片报告 / CHROMA', description: '按实际聆听日期回顾唱片。' };

export default function YearInMusicPage() {
  return <YearInMusic />;
}
