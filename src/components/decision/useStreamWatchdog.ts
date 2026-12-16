'use client';

import { useCallback, useEffect, useRef } from 'react';

interface UseStreamWatchdogParams {
  isGenerating: boolean;
  activityDep: unknown;
  inactivityMs: number;
  hardCapMs: number;
  onTimeout: () => void;
}

/**
 * Dual-timer stream watchdog enforcing an inactivity timeout (reset on stream activity)
 * and an overall hard-cap timeout while AI generation is active.
 */
export function useStreamWatchdog({
  isGenerating,
  activityDep,
  inactivityMs,
  hardCapMs,
  onTimeout,
}: UseStreamWatchdogParams): { clearWatchdogTimers: () => void } {
  const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hardCapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onTimeoutRef = useRef(onTimeout);

  useEffect(() => {
    onTimeoutRef.current = onTimeout;
  }, [onTimeout]);

  const clearWatchdogTimers = useCallback(() => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
    if (hardCapTimerRef.current) {
      clearTimeout(hardCapTimerRef.current);
      hardCapTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isGenerating) {
      clearWatchdogTimers();
      return;
    }

    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
    }
    inactivityTimerRef.current = setTimeout(() => {
      onTimeoutRef.current();
    }, inactivityMs);

    if (!hardCapTimerRef.current) {
      hardCapTimerRef.current = setTimeout(() => {
        onTimeoutRef.current();
      }, hardCapMs);
    }
  }, [isGenerating, activityDep, inactivityMs, hardCapMs, clearWatchdogTimers]);

  useEffect(() => clearWatchdogTimers, [clearWatchdogTimers]);

  return { clearWatchdogTimers };
}
