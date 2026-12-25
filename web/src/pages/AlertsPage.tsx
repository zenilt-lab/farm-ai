import React, { useState } from 'react';
import { Bell, LogOut } from 'lucide-react';
import { api, clearSession, getApiBase } from '../api';
import { PageTitle } from '../components/ui';
import { useI18n } from '../i18n';
import type { AlertItem, AreaUnit, Language } from '../types';

export function AlertsPage({
  alerts,
  onRefreshAlerts,
  onLogout,
}: {
  alerts: AlertItem[];
  onRefreshAlerts: () => Promise<void>;
  onLogout: () => void;
}) {
  const { lang, setLang, unit, setUnit, t, clock, day } = useI18n();
  const [apiUrl, setApiUrl] = useState(getApiBase());
  const [msg, setMsg] = useState('');

  const markRead = async (id: number) => {
    try {
      await api.post(`/alerts/${id}/read`);
      await onRefreshAlerts();
    } catch {
      setMsg(t('tryAgain'));
    }
  };

  const when = (iso: string) => {
    const local = new Date(`${iso}Z`); // the server sends UTC without saying so
    const date = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
    return `${day(date)}, ${clock(local.toISOString())}`;
  };

  return (
    <div className="space-y-4">
      <PageTitle title={t('alerts')} />
      {msg && <p role="status" className="rounded-xl bg-amber-100 p-4 text-base">{msg}</p>}
      {alerts.length === 0 && <div className="farm-card p-4 text-base text-farm-muted">{t('noAlerts')}</div>}
      {alerts.map((a) => (
        <article key={a.id} className={`farm-card flex gap-3 p-4 ${a.read ? 'opacity-60' : ''}`}>
          <Bell className={`h-6 w-6 shrink-0 ${a.severity === 'info' ? 'text-farm-primary' : 'text-red-600'}`} />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold leading-snug">{a.title}</h2>
            <p className="whitespace-pre-line text-base text-farm-muted">{a.message}</p>
            <p className="text-sm text-farm-muted">{when(a.created_at)}</p>
          </div>
          {!a.read && (
            <button type="button" onClick={() => void markRead(a.id)} className="self-start rounded-full border border-farm-border px-4 py-2 text-base font-semibold text-farm-primary">
              {t('markRead')}
            </button>
          )}
        </article>
      ))}

      <h2 className="pt-2 text-xl font-extrabold">{t('settings')}</h2>
      <section className="farm-card space-y-3 p-4">
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-farm-muted">{t('language')}</span>
          <select value={lang} onChange={(e) => setLang(e.target.value as Language)} className="farm-input">
            <option value="en">English</option>
            <option value="gu">ગુજરાતી</option>
            <option value="hi">हिन्दी</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-farm-muted">{t('areaUnit')}</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value as AreaUnit)} className="farm-input">
            {(['bigha', 'acre', 'ha'] as const).map((u) => <option key={u} value={u}>{t(u)}</option>)}
          </select>
        </label>
        <details>
          <summary className="py-1 text-base font-semibold text-farm-muted">{t('serverUrl')}</summary>
          <div className="mt-2 flex gap-2">
            <input value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} aria-label={t('serverUrl')} className="farm-input" />
            <button
              type="button"
              className="farm-btn-secondary"
              onClick={() => {
                localStorage.setItem('farmai_api_base', apiUrl.trim());
                setMsg(t('serverSaved'));
              }}
            >
              {t('save')}
            </button>
          </div>
        </details>
        <button
          type="button"
          onClick={() => {
            clearSession();
            onLogout();
          }}
          className="farm-btn-secondary w-full text-red-700"
        >
          <LogOut className="h-5 w-5" /> {t('logout')}
        </button>
      </section>
    </div>
  );
}
