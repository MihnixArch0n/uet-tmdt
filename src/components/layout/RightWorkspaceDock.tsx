'use client';

import React, { useEffect } from 'react';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import { DetailDrawer } from '@/components/analytics/DetailDrawer';
import { MarketResearchFilterPanelDrawer } from '@/components/filters/MarketResearchFilterPanel';
import { SiteSelectionPanel } from '@/components/decision/SiteSelectionTool';

export function RightWorkspaceDock() {
  const activeRightPanel = useMapStore((s) => s.activeRightPanel);
  const setActiveRightPanel = useMapStore((s) => s.setActiveRightPanel);
  const clearSelectedEntity = useMapStore((s) => s.clearSelectedEntity);
  const isAiModalOpen = useMapStore((s) => s.isAiModalOpen);
  const isCompareMode = useSiteScoringStore((s) => s.isCompareMode);

  useEffect(() => {
    if (activeRightPanel === 'none') return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isAiModalOpen || useMapStore.getState().isAiModalOpen) return;
      if (activeRightPanel === 'detail') {
        clearSelectedEntity();
      } else {
        setActiveRightPanel('none');
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [activeRightPanel, isAiModalOpen, clearSelectedEntity, setActiveRightPanel]);

  if (activeRightPanel === 'none') return null;

  return (
    <div
      data-testid="right-workspace-dock"
      className={`fixed sm:absolute top-[4.5rem] sm:top-4 bottom-3 sm:bottom-4 right-3 sm:right-4 z-20 flex flex-col overflow-hidden bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 transition-all duration-200 w-[calc(100vw-1.5rem)] sm:w-[400px] lg:w-[420px]${
        activeRightPanel === 'site' && isCompareMode ? ' xl:w-[500px]' : ''
      }`}
    >
      {activeRightPanel === 'detail' && <DetailDrawer />}
      {activeRightPanel === 'filter' && <MarketResearchFilterPanelDrawer />}
      {activeRightPanel === 'site' && <SiteSelectionPanel />}
    </div>
  );
}
