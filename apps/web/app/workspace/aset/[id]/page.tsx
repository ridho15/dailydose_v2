import type { Metadata } from 'next';
import { DetailAsetView } from './detail-aset-view';

export const metadata: Metadata = { title: 'Detail aset' };

export default async function DetailAsetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DetailAsetView id={id} />;
}
