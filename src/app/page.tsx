'use client';

import dynamic from 'next/dynamic';
import { Loader2 } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { RightWorkspaceDock } from '@/components/layout/RightWorkspaceDock';
import { AiConsultantDialog } from '@/components/decision/AiConsultantDialog';
import { HiddenAuthModal } from '@/components/auth/HiddenAuthModal';
import { useTranslation } from '@/lib/i18n/useTranslation';

function MapLoadingFallback() {
  const { t } = useTranslation();
  return (
    <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-100 dark:bg-zinc-950 text-zinc-500 dark:text-zinc-400 gap-3">
      <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
      <span className="text-sm font-medium">{t.app.loadingMap}</span>
    </div>
  );
}

// Dynamically import BaseMap with ssr: false to prevent WeMap GL 'window is not defined' errors
const BaseMap = dynamic(() => import('@/components/map/BaseMap'), {
  ssr: false,
  loading: () => <MapLoadingFallback />,
});

export default function Home() {
  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      {/* 1. Header & Navigation Toolbar */}
      <Navbar />

      {/* 2. Fullscreen Digital Map Canvas & Floating Overlays */}
      <main className="relative flex-1 w-full h-[calc(100vh-4rem)] overflow-hidden">
        {/* WeMap GL JS Base Map */}
        <BaseMap />

        {/* Unified Right Workspace Dock (Detail / Filters / Site Selection) */}
        <RightWorkspaceDock />

        {/* Strategic AI Consultant Modal */}
        <AiConsultantDialog />

        {/* Hidden Live AI Access Modal (Ctrl+Shift+L) */}
        <HiddenAuthModal />
      </main>
    </div>
  );
}
