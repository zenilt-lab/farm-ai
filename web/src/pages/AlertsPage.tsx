import React, { useState } from 'react';
import { Bell, LogOut, MessageCircle, Settings } from 'lucide-react';
import { api, clearSession, getApiBase } from '../api';
import { DataBadge, SectionHeader } from '../components/ui';
import { PageReveal } from '../components/MotionPrimitives';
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
  const { lang, setLang, unit, setUnit, t } = useI18n();
  const [apiUrl, setApiUrl] = useState(getApiBase());
  const [savedMsg, setSavedMsg] = useState('');

  const markRead = async (id: number) => {
    await api.post(`/alerts/${id}/read`);
    await onRefreshAlerts();
  };

  const saveApiUrl = () => {
    localStorage.setItem('farmai_api_base', apiUrl.trim());
    setSavedMsg('API URL saved. Reload app to reconnect if changed.');
  };

  return (
    <PageReveal className="space-y-4">
      <SectionHeader
        title="Alerts & Settings"
        subtitle="Weather pivots, WhatsApp/SMS previews, language & backend URL"
      />

      {/* Alerts List */}
      <div className="space-y-2.5">
        {alerts.length === 0 ? (
          <div className="farm-card p-4 text-center text-xs text-farm-muted">No alerts yet.</div>
        ) : (
          alerts.map((a) => (
            <div key={a.id} className={`farm-card p-4 space-y-2 ${a.read ? 'opacity-70' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sm font-bold text-farm-primary-dark">
                  <Bell className="h-4 w-4 text-farm-accent" /> {a.title}
                </div>
                <DataBadge
                  kind={a.severity === 'urgent' ? 'warning' : a.severity === 'warning' ? 'estimate' : 'live'}
                  label={a.kind}
                />
              </div>
              <p className="text-xs text-farm-muted">{a.message}</p>
              {a.whatsapp_preview && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-[11px] text-emerald-950 whitespace-pre-line">
                  <div className="mb-1 flex items-center gap-1 font-bold text-emerald-800">
                    <MessageCircle className="h-3.5 w-3.5" /> WhatsApp / SMS Preview
                  </div>
                  {a.whatsapp_preview}
                </div>
              )}
              {!a.read && (
                <button
                  type="button"
                  onClick={() => void markRead(a.id)}
                  className="text-xs font-semibold text-farm-primary"
                >
                  Mark read
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Preferences */}
      <div className="farm-card p-4 space-y-3">
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Settings className="h-4 w-4 text-farm-primary" /> App Settings
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-farm-muted">Language</label>
            <select value={lang} onChange={(e) => setLang(e.target.value as Language)} className="farm-input text-xs">
              <option value="en">English</option>
              <option value="gu">ગુજરાતી</option>
              <option value="hi">हिन्दी</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-farm-muted">Area Unit</label>
            <select value={unit} onChange={(e) => setUnit(e.target.value as AreaUnit)} className="farm-input text-xs">
              <option value="bigha">Bigha (Gujarat)</option>
              <option value="acre">Acre</option>
              <option value="ha">Hectare</option>
            </select>
          </div>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-farm-muted">
            Backend API URL (the phone app needs an https:// address)
          </label>
          <div className="flex gap-2">
            <input value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} className="farm-input flex-1 text-xs" />
            <button type="button" onClick={saveApiUrl} className="farm-btn-secondary px-3 text-xs">
              {t('save')}
            </button>
          </div>
          {savedMsg && <div className="mt-1 text-[11px] text-farm-primary">{savedMsg}</div>}
        </div>
        <button
          type="button"
          onClick={() => {
            clearSession();
            onLogout();
          }}
          className="farm-btn-secondary w-full text-xs text-red-700 border-red-200 hover:bg-red-50"
        >
          <LogOut className="h-4 w-4" /> {t('logout')}
        </button>
      </div>
    </PageReveal>
  );
}
