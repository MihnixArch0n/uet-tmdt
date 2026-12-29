'use client';

import { useCallback, useEffect, useRef } from 'react';

interface UseStreamWatchdogParams {
  isGenerating: boolean;
  activityDep: unknown;
  inactivityMs: number;
  onTimeout: () => void;
}

/**
 * Inactivity-only stream watchdog that resets whenever stream activity updates
 * so active AI generations are never cut off by an artificial hard cap.
 */
export function useStreamWatchdog({
  isGenerating,
  activityDep,
  inactivityMs,
  onTimeout,
}: UseStreamWatchdogParams): { clearWatchdogTimers: () => void } {
  const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onTimeoutRef = useRef(onTimeout);

  useEffect(() => {
    onTimeoutRef.current = onTimeout;
  }, [onTimeout]);

  const clearWatchdogTimers = useCallback(() => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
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
  }, [isGenerating, activityDep, inactivityMs, clearWatchdogTimers]);

  useEffect(() => clearWatchdogTimers, [clearWatchdogTimers]);

  return { clearWatchdogTimers };
}
