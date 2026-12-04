import type { Metadata } from 'next';
import { LaporanMemberView } from './laporan-member-view';

export const metadata: Metadata = { title: 'Laporan member' };

export default function LaporanMemberPage() {
  return <LaporanMemberView />;
}
