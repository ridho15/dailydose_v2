import type { Metadata } from 'next';
import { PantauChatView } from './pantau-chat-view';

export const metadata: Metadata = { title: 'Pantau chat member' };

export default function PantauChatPage() {
  return <PantauChatView />;
}
