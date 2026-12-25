const DEFAULT_API = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';

export function getApiBase(): string {
  return localStorage.getItem('farmai_api_base') || DEFAULT_API;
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

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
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

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      msg = err.detail || err.message || msg;
    } catch {
      // ignore json parse failure
    }
    throw new Error(msg);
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
  del: (path: string) => request<void>(path, { method: 'DELETE' }),
};

/** Offline-friendly JSON cache helpers for low-signal rural fields */
export function cacheSave<T>(key: string, data: T) {
  try {
    localStorage.setItem(`farmai_cache_${key}`, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}

export function cacheLoad<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(`farmai_cache_${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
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
