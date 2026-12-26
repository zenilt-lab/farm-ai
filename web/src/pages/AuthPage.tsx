import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Settings2, ShieldCheck, Sparkles, Sprout } from 'lucide-react';
import { BACK, useBack } from '../back';
import { api, ApiError, getApiBase, saveSession } from '../api';
import { useI18n } from '../i18n';
import { WhatsAppLogin } from '../components/WhatsAppLogin';
import type { Language, User } from '../types';

export function AuthPage({ onAuth }: { onAuth: (user: User) => void }) {
  const { lang, setLang, t } = useI18n();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  useBack(BACK.page, mode === 'register', () => setMode('login'));
  const [whatsApp, setWhatsApp] = useState(false); // the server has a WhatsApp number that sends codes
  const [way, setWay] = useState<'whatsapp' | 'password'>('whatsapp');
  const [forgot, setForgot] = useState(false);
  const withCode = whatsApp && way === 'whatsapp';
  useEffect(() => {
    api.get<{ whatsapp: boolean }>('/auth/options').then((o) => setWhatsApp(o.whatsapp), () => undefined);
  }, []);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showServer, setShowServer] = useState(false);
  const [serverUrl, setServerUrl] = useState(getApiBase());
  const [savedNotice, setSavedNotice] = useState('');

  const saveServerUrl = () => {
    const cleaned = serverUrl.trim().replace(/\/+$/, '');
    localStorage.setItem('farmai_api_base', cleaned);
    setServerUrl(cleaned);
    setError('');
    setSavedNotice('Server URL saved! Now tap Try Demo Farmer.');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const path = mode === 'login' ? '/auth/login' : '/auth/register';
      const body = mode === 'login' ? { phone, password } : { name, phone, password, language: lang };
      const res = await api.post<{ access_token: string; user: User }>(path, body);
      saveSession(res.access_token, res.user);
      onAuth(res.user);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 401) setError(t('wrongPassword'));
      else if (status === 400 && mode === 'register') setError(t('hasAccount'));
      else setError(err instanceof ApiError ? err.message : t('noSignal'));
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async () => {
    setError('');
    setSavedNotice('');
    setBusy(true);
    try {
      const res = await api.post<{ access_token: string; user: User }>('/auth/demo');
      saveSession(res.access_token, res.user);
      onAuth(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('noSignal'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-gradient-to-b from-green-800 via-farm-primary to-farm-bg px-4 py-8 pt-safe pb-safe">
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="mx-auto w-full max-w-md"
      >
        <div className="mb-5 flex flex-col items-center text-center text-white">
          <img src="/icon.svg" alt="FARM AI" className="mb-3 h-16 w-16 rounded-2xl shadow-lg" />
          <h1 className="text-3xl font-extrabold tracking-tight">{t('appName')}</h1>
          <p className="mt-1 text-sm text-green-100">{t('tagline')}</p>

          <div className="mt-3 flex gap-1.5">
            {(['en', 'gu', 'hi'] as Language[]).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                  lang === l ? 'bg-white text-farm-primary' : 'bg-white/20 text-white hover:bg-white/30'
                }`}
              >
                {l === 'en' ? 'English' : l === 'gu' ? 'ગુજરાતી' : 'हिन्दी'}
              </button>
            ))}
          </div>
        </div>

        <div className="farm-card p-5">
          <button
            type="button"
            onClick={() => void handleDemo()}
            disabled={busy}
            className="farm-btn-accent mb-4 w-full text-sm shadow-sm"
          >
            <Sparkles className="h-4 w-4" />
            {t('demoBtn')}
          </button>

          {withCode && (
            <WhatsAppLogin
              forgot={forgot}
              onDone={onAuth}
              onPassword={() => {
                setForgot(false);
                setWay('password');
              }}
            />
          )}

          {!withCode && (
          <>
          <div className="mb-4 grid grid-cols-2 rounded-xl bg-green-50 p-1">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`rounded-lg py-2 text-xs font-bold transition ${
                mode === 'login' ? 'bg-white text-farm-primary-dark shadow-sm' : 'text-slate-500'
              }`}
            >
              {t('signIn')}
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`rounded-lg py-2 text-xs font-bold transition ${
                mode === 'register' ? 'bg-white text-farm-primary-dark shadow-sm' : 'text-slate-500'
              }`}
            >
              {t('register')}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'register' && (
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('namePh')}
                className="farm-input"
              />
            )}
            <input
              required
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t('phonePh')}
              className="farm-input"
            />
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('passwordPh')}
              className="farm-input"
            />

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                {error}
              </div>
            )}

            <button type="submit" disabled={busy} className="farm-btn-primary w-full">
              {mode === 'login' ? t('signIn') : t('register')}
              <ArrowRight className="h-4 w-4" />
            </button>
            {whatsApp && (
              <button
                type="button"
                onClick={() => {
                  setForgot(mode === 'login');
                  setError('');
                  setWay('whatsapp');
                }}
                className="min-h-[44px] w-full text-sm font-semibold text-farm-primary"
              >
                {mode === 'login' ? t('forgot') : t('waTitle')}
              </button>
            )}
          </form>
          </>
          )}

          <div className="mt-4 flex items-center justify-center gap-4 text-[11px] text-farm-muted">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-farm-primary" /> Verified ICAR Rules
            </span>
            <span className="inline-flex items-center gap-1">
              <Sprout className="h-3.5 w-3.5 text-farm-primary" /> Organic First
            </span>
          </div>

          <div className="mt-3 border-t border-green-100 pt-3">
            <button
              type="button"
              onClick={() => setShowServer((s) => !s)}
              className="mx-auto flex items-center gap-1.5 text-[11px] font-semibold text-farm-muted hover:text-farm-primary"
            >
              <Settings2 className="h-3.5 w-3.5" />
              {showServer ? 'Hide Server URL' : 'Server URL'}
            </button>
            {showServer && (
              <div className="mt-2 space-y-2 rounded-xl bg-green-50/70 p-2.5">
                <p className="text-[11px] text-farm-muted">
                  Use your online server address. The phone app only connects to addresses that start with{' '}
                  <b>https://</b>
                </p>
                <div className="flex gap-1.5">
                  <input
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder="https://your-server/api/v1"
                    className="farm-input flex-1 text-xs min-h-[40px]"
                  />
                  <button
                    type="button"
                    onClick={saveServerUrl}
                    className="rounded-xl bg-farm-primary px-3 text-xs font-bold text-white"
                  >
                    Save
                  </button>
                </div>
                {savedNotice && (
                  <div className="text-[11px] font-semibold text-farm-primary">{savedNotice}</div>
                )}
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
