import type { User } from './types';

const DEFAULT_API = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';

export function getApiBase(): string {
  const saved = localStorage.getItem('farmai_api_base');
  // The phone app blocks http:// addresses, so an old one saved there can never work
  if (!saved || (window.location.protocol === 'https:' && saved.startsWith('http:'))) return DEFAULT_API;
  return saved;
}

export function getAssetUrl(path: string | null | undefined): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('data:')) return path;
  const origin = getApiBase().replace(/\/api\/v1\/?$/, '');
  return `${origin}${path.startsWith('/') ? '' : '/'}${path}`;
}

export function getToken(): string | null {
  return localStorage.getItem('farmai_token');
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem('farmai_token', token);
  else localStorage.removeItem('farmai_token');
}

const USER_KEY = 'farmai_user';
const CACHE_PREFIX = 'farmai_cache_';

/** Remembers who is signed in, so the app can open without signal. */
export function saveSession(token: string, user: User) {
  clearSession(); // never show the previous person's farm on a shared phone
  setToken(token);
  saveUser(user);
}

export function saveUser(user: User) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function loadUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export function clearSession() {
  setToken(null);
  localStorage.removeItem(USER_KEY);
  Object.keys(localStorage)
    .filter((key) => key.startsWith(CACHE_PREFIX))
    .forEach((key) => localStorage.removeItem(key));
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const AWAKE_MS = 10 * 60 * 1000; // the free server sleeps after 15 minutes without use
const WAKE_LIMIT_MS = 120 * 1000;
const POLL_MS = 3000;
/** Fired on window with detail true while the server is starting, false when it is ready */
export const WAKING_EVENT = 'farmai-waking';
let lastAnswer = 0;
let waking: Promise<void> | null = null;

/** Waits until the server runs. While starting it sends error pages, which a phone reports as "Failed to fetch". */
async function wakeServer(): Promise<void> {
  const health = `${getApiBase().replace(/\/api\/v1\/?$/, '')}/health`;
  const giveUp = Date.now() + WAKE_LIMIT_MS;
  const notice = setTimeout(() => window.dispatchEvent(new CustomEvent(WAKING_EVENT, { detail: true })), 2500);
  try {
    while (Date.now() < giveUp) {
      try {
        if ((await fetch(health, { cache: 'no-store' })).ok) return;
      } catch {
        // Unreadable answer or no signal? This request fails only without signal, and then there is no point in waiting.
        await fetch(health, { mode: 'no-cors', cache: 'no-store' });
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  } finally {
    clearTimeout(notice);
    window.dispatchEvent(new CustomEvent(WAKING_EVENT, { detail: false }));
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (Date.now() - lastAnswer > AWAKE_MS) {
    waking ??= wakeServer().finally(() => (waking = null));
    await waking;
  }
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${getApiBase()}${path}`, {
    ...options,
    headers,
  });

  lastAnswer = Date.now();
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      // Validation errors arrive as a list of { msg }
      msg = Array.isArray(err.detail)
        ? err.detail.map((d: { msg: string }) => d.msg).join('. ')
        : err.detail || err.message || msg;
    } catch {
      // ignore json parse failure
    }
    throw new ApiError(msg, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const api = {
  get: <T>(path: string) => request<T>(path, { method: 'GET' }),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
    }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: 'PATCH',
      body: JSON.stringify(body ?? {}),
    }),
  put: <T>(path: string, body: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  del: (path: string) => request<void>(path, { method: 'DELETE' }),
};

/** Offline-friendly JSON cache helpers for low-signal rural fields */
export function cacheSave<T>(key: string, data: T) {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}

export function cacheLoad<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function cacheRemove(key: string) {
  localStorage.removeItem(`${CACHE_PREFIX}${key}`);
}

/** Capacitor-friendly native share with Web Share / Clipboard fallback */
export async function shareLink(title: string, text: string, url: string) {
  try {
    const { Share } = await import('@capacitor/share');
    await Share.share({ title, text, url, dialogTitle: title });
    return true;
  } catch {
    if (navigator.share) {
      await navigator.share({ title, text, url });
      return true;
    }
    await navigator.clipboard.writeText(`${text}\n${url}`);
    return false;
  }
}
