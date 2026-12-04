import type { Metadata } from 'next';
import { ContactView } from './contact-view';

export const metadata: Metadata = {
  title: 'Hubungi Kami',
  description: 'Hubungi tim Daily Dose Pilates untuk bantuan kelas, paket, dan kunjungan studio.',
};

export default function ContactPage() {
  return <ContactView />;
}
