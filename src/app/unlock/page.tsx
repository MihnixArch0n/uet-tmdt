import type { Metadata } from 'next';
import { AiAccessPanel } from '@/components/auth/AiAccessPanel';

export const metadata: Metadata = {
  title: 'AtlasIQ Access',
  robots: { index: false, follow: false },
};

export default function UnlockPage() {
  return (
    <main className="min-h-screen w-full flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 p-4">
      <AiAccessPanel variant="page" />
    </main>
  );
}
