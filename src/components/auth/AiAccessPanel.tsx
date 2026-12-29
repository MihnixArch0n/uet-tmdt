'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useTranslation } from '@/lib/i18n/useTranslation';

export const AI_AUTH_CHANGE_EVENT = 'atlasiq:ai-auth-changed';

interface AiSessionResponse {
  mode: 'mock' | 'live';
  authRequired: boolean;
  configured: boolean;
  authenticated: boolean;
  expiresAt: number | null;
}

interface AiAccessPanelProps {
  variant: 'page' | 'modal';
  onClose?: () => void;
}

const COPY = {
  vi: {
    title: 'Quyền truy cập AtlasIQ AI Live',
    subtitle: 'Xác thực phiên làm việc cho chế độ AI_MODE=live',
    loading: 'Đang kiểm tra trạng thái phiên...',
    close: 'Đóng',
    backToMap: 'Quay lại bản đồ',
    retry: 'Thử lại',
    loadError: 'Không thể kiểm tra trạng thái phiên. Vui lòng thử lại.',
    mockTitle: 'Đang ở chế độ mô phỏng (AI_MODE=mock)',
    mockBody:
      'Chế độ AI_MODE=mock đang hoạt động nên không yêu cầu đăng nhập để sử dụng cố vấn AI.',
    unconfiguredTitle: 'Chưa cấu hình xác thực trên máy chủ',
    unconfiguredBody:
      'Cần thiết lập cả AI_ACCESS_PASSWORD và AI_SESSION_SECRET trên máy chủ để mở khóa chế độ AI_MODE=live.',
    unlockedBadge: 'Đã mở khóa AI Live',
    unlockedBody: 'Phiên truy cập AI Live đang hoạt động trên trình duyệt này.',
    expiresLabel: 'Hết hạn lúc',
    logout: 'Đăng xuất',
    loggingOut: 'Đang đăng xuất...',
    logoutError: 'Không thể đăng xuất lúc này. Vui lòng thử lại.',
    passwordLabel: 'Mật khẩu truy cập',
    passwordPlaceholder: 'Nhập mật khẩu truy cập...',
    showPassword: 'Hiện mật khẩu',
    hidePassword: 'Ẩn mật khẩu',
    submit: 'Mở khóa',
    submitting: 'Đang xác thực...',
    emptyPassword: 'Vui lòng nhập mật khẩu.',
    invalidPassword: 'Mật khẩu không chính xác.',
    invalidPasswordRemaining: 'Mật khẩu không chính xác. Còn {count} lần thử.',
    rateLimited: 'Quá nhiều lần thử sai. Vui lòng thử lại sau {seconds} giây.',
    serviceUnavailable: 'Hệ thống xác thực AI Live hiện chưa sẵn sàng trên máy chủ.',
    genericError: 'Xác thực thất bại. Vui lòng thử lại.',
    networkError: 'Lỗi kết nối mạng. Vui lòng kiểm tra kết nối và thử lại.',
  },
  en: {
    title: 'AtlasIQ Live AI Access',
    subtitle: 'Session authentication for AI_MODE=live',
    loading: 'Checking session status...',
    close: 'Close',
    backToMap: 'Back to map',
    retry: 'Retry',
    loadError: 'Unable to check session status. Please retry.',
    mockTitle: 'Mock mode active (AI_MODE=mock)',
    mockBody:
      'AI_MODE=mock is active, so no login is required to use the AI consultant.',
    unconfiguredTitle: 'Server authentication not configured',
    unconfiguredBody:
      'AI_ACCESS_PASSWORD and AI_SESSION_SECRET must both be set on the server to enable AI_MODE=live access.',
    unlockedBadge: 'Live AI unlocked',
    unlockedBody: 'Your Live AI access session is active on this browser.',
    expiresLabel: 'Expires at',
    logout: 'Log out',
    loggingOut: 'Logging out...',
    logoutError: 'Unable to log out right now. Please retry.',
    passwordLabel: 'Access password',
    passwordPlaceholder: 'Enter access password...',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    submit: 'Unlock',
    submitting: 'Verifying...',
    emptyPassword: 'Please enter a password.',
    invalidPassword: 'Invalid access password.',
    invalidPasswordRemaining: 'Invalid access password. {count} attempts left.',
    rateLimited: 'Too many failed attempts. Please retry in {seconds}s.',
    serviceUnavailable: 'Live AI authentication is not available on the server.',
    genericError: 'Authentication failed. Please retry.',
    networkError: 'Network error. Please check your connection and retry.',
  },
} as const;

function formatExpiry(expiresAt: number | null, language: 'vi' | 'en'): string | null {
  if (!expiresAt) return null;
  try {
    return new Intl.DateTimeFormat(language === 'vi' ? 'vi-VN' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(expiresAt));
  } catch {
    return new Date(expiresAt).toLocaleString();
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isAiSessionResponse(value: unknown): value is AiSessionResponse {
  return (
    isPlainObject(value) &&
    (value.mode === 'mock' || value.mode === 'live') &&
    typeof value.authRequired === 'boolean' &&
    typeof value.configured === 'boolean' &&
    typeof value.authenticated === 'boolean' &&
    (value.expiresAt === null || typeof value.expiresAt === 'number')
  );
}

async function fetchAiSession(
  signal: AbortSignal,
): Promise<AiSessionResponse | null> {
  const response = await fetch('/api/auth/session', {
    method: 'GET',
    cache: 'no-store',
    signal,
  });
  if (!response.ok) return null;
  const raw: unknown = await response.json();
  return isAiSessionResponse(raw) ? raw : null;
}

export function AiAccessPanel({ variant, onClose }: AiAccessPanelProps) {
  const { language } = useTranslation();
  const copy = COPY[language];
  const router = useRouter();

  const [session, setSession] = useState<AiSessionResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const sessionAbortRef = useRef<AbortController | null>(null);

  const loadSession = useCallback(async () => {
    sessionAbortRef.current?.abort();
    const controller = new AbortController();
    sessionAbortRef.current = controller;

    try {
      const data = await fetchAiSession(controller.signal);
      if (controller.signal.aborted) return;
      if (!data) {
        setLoadFailed(true);
        return;
      }
      setSession(data);
    } catch {
      if (controller.signal.aborted) return;
      setLoadFailed(true);
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, []);

  const handleRetrySession = () => {
    setIsLoading(true);
    setLoadFailed(false);
    setErrorMessage(null);
    void loadSession();
  };

  useEffect(() => {
    const controller = new AbortController();
    sessionAbortRef.current = controller;

    fetchAiSession(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data) {
          setLoadFailed(true);
          return;
        }
        setSession(data);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setLoadFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!password) {
      setErrorMessage(copy.emptyPassword);
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ password }),
      });

      let payload: Record<string, unknown> = {};
      try {
        const raw: unknown = await response.json();
        if (isPlainObject(raw)) {
          payload = raw;
        }
      } catch {
        // ignore non-JSON body
      }

      if (response.ok) {
        const expiresAt =
          typeof payload.expiresAt === 'number' ? payload.expiresAt : null;
        setPassword('');
        setSession({
          mode: payload.mode === 'mock' ? 'mock' : 'live',
          authRequired: Boolean(payload.authRequired ?? true),
          configured: true,
          authenticated: true,
          expiresAt,
        });
        window.dispatchEvent(new CustomEvent(AI_AUTH_CHANGE_EVENT));
        if (variant === 'page') {
          router.push('/');
        } else {
          onClose?.();
        }
        return;
      }

      if (response.status === 401) {
        const remaining =
          typeof payload.remainingAttempts === 'number' &&
          Number.isFinite(payload.remainingAttempts)
            ? payload.remainingAttempts
            : null;
        setErrorMessage(
          remaining !== null
            ? copy.invalidPasswordRemaining.replace('{count}', String(remaining))
            : copy.invalidPassword,
        );
        return;
      }

      if (response.status === 429) {
        const retryHeader = Number(response.headers.get('Retry-After'));
        const seconds =
          typeof payload.retryAfterSeconds === 'number' &&
          Number.isFinite(payload.retryAfterSeconds)
            ? payload.retryAfterSeconds
            : Number.isFinite(retryHeader) && retryHeader > 0
              ? retryHeader
              : 60;
        setErrorMessage(
          copy.rateLimited.replace('{seconds}', String(seconds)),
        );
        return;
      }

      if (response.status === 503) {
        setErrorMessage(copy.serviceUnavailable);
        return;
      }

      setErrorMessage(copy.genericError);
    } catch {
      setErrorMessage(copy.networkError);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        cache: 'no-store',
      });
      if (!response.ok) {
        setErrorMessage(copy.logoutError);
        return;
      }
      setPassword('');
      setSession((prev) =>
        prev
          ? { ...prev, authenticated: false, expiresAt: null }
          : {
              mode: 'live',
              authRequired: true,
              configured: true,
              authenticated: false,
              expiresAt: null,
            },
      );
      window.dispatchEvent(new CustomEvent(AI_AUTH_CHANGE_EVENT));
    } catch {
      setErrorMessage(copy.networkError);
    } finally {
      setIsLoggingOut(false);
    }
  };

  const renderBackOrClose = (label?: string) => {
    if (variant === 'page') {
      return (
        <Link
          href="/"
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{label ?? copy.backToMap}</span>
        </Link>
      );
    }
    return (
      <button
        type="button"
        onClick={onClose}
        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer transition-colors"
      >
        <span>{label ?? copy.close}</span>
      </button>
    );
  };

  const formattedExpiry = formatExpiry(session?.expiresAt ?? null, language);

  return (
    <div
      data-testid="ai-access-panel"
      className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden text-zinc-900 dark:text-zinc-100"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-600 text-white shadow-sm shrink-0">
            {session?.mode === 'live' && session.authenticated ? (
              <ShieldCheck className="w-4 h-4" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold truncate">{copy.title}</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              {copy.subtitle}
            </p>
          </div>
        </div>

        {variant === 'modal' && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.close}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="px-5 py-5 space-y-4">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2.5 py-8 text-xs text-zinc-500 dark:text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
            <span>{copy.loading}</span>
          </div>
        ) : loadFailed || !session ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 p-3.5 text-xs text-rose-800 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span>{copy.loadError}</span>
            </div>
            <div className="flex items-center justify-end gap-2">
              {renderBackOrClose()}
              <button
                type="button"
                onClick={handleRetrySession}
                className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                {copy.retry}
              </button>
            </div>
          </div>
        ) : session.mode === 'mock' ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/40 p-3.5 text-xs text-indigo-900 dark:text-indigo-200">
              <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">{copy.mockTitle}</p>
                <p className="leading-relaxed opacity-90">{copy.mockBody}</p>
              </div>
            </div>
            <div className="flex justify-end">{renderBackOrClose()}</div>
          </div>
        ) : !session.configured ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">{copy.unconfiguredTitle}</p>
                <p className="leading-relaxed opacity-90">
                  {copy.unconfiguredBody}
                </p>
              </div>
            </div>
            <div className="flex justify-end">{renderBackOrClose()}</div>
          </div>
        ) : session.authenticated ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 text-xs text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <span
                  data-testid="ai-access-status"
                  className="inline-flex items-center rounded-full bg-emerald-100 dark:bg-emerald-900/60 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200"
                >
                  {copy.unlockedBadge}
                </span>
                <p className="leading-relaxed opacity-90">{copy.unlockedBody}</p>
                {formattedExpiry && (
                  <p className="text-[11px] font-medium opacity-80">
                    {copy.expiresLabel}: {formattedExpiry}
                  </p>
                )}
              </div>
            </div>

            {errorMessage && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-800 dark:text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              {renderBackOrClose()}
              <button
                type="button"
                data-testid="ai-access-logout-btn"
                onClick={() => void handleLogout()}
                disabled={isLoggingOut}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 disabled:opacity-60 disabled:cursor-not-allowed text-white dark:text-zinc-900 text-xs font-semibold cursor-pointer transition-colors"
              >
                {isLoggingOut ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LogOut className="w-3.5 h-3.5" />
                )}
                <span>{isLoggingOut ? copy.loggingOut : copy.logout}</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="ai-access-password"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                {copy.passwordLabel}
              </label>
              <div className="relative">
                <input
                  id="ai-access-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  autoComplete="current-password"
                  disabled={isSubmitting}
                  placeholder={copy.passwordPlaceholder}
                  data-testid="ai-access-password-input"
                  className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 pl-3.5 pr-10 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 disabled:opacity-60 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? copy.hidePassword : copy.showPassword}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer transition-colors"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-800 dark:text-rose-200"
              >
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              {renderBackOrClose()}
              <button
                type="submit"
                data-testid="ai-access-submit-btn"
                disabled={isSubmitting}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-sm cursor-pointer transition-colors"
              >
                {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isSubmitting ? copy.submitting : copy.submit}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
