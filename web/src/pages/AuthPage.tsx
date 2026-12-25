import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, ShieldCheck, Sparkles, Sprout } from 'lucide-react';
import { api, setToken } from '../api';
import { useI18n } from '../i18n';
import type { Language, User } from '../types';

export function AuthPage({ onAuth }: { onAuth: (user: User) => void }) {
  const { lang, setLang, t } = useI18n();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const path = mode === 'login' ? '/auth/login' : '/auth/register';
      const body = mode === 'login' ? { phone, password } : { name, phone, password, language: lang };
      const res = await api.post<{ access_token: string; user: User }>(path, body);
      setToken(res.access_token);
      onAuth(res.user);
    } catch (err: any) {
      setError(err?.message || 'Unable to sign in. Check API connection.');
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await api.post<{ access_token: string; user: User }>('/auth/demo');
      setToken(res.access_token);
      onAuth(res.user);
    } catch (err: any) {
      setError(err?.message || 'Could not reach backend API. Is it running?');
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
                placeholder="Your name (e.g. Rameshbhai Patel)"
                className="farm-input"
              />
            )}
            <input
              required
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Mobile number"
              className="farm-input"
            />
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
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
          </form>

          <div className="mt-4 flex items-center justify-center gap-4 text-[11px] text-farm-muted">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-farm-primary" /> Verified ICAR Rules
            </span>
            <span className="inline-flex items-center gap-1">
              <Sprout className="h-3.5 w-3.5 text-farm-primary" /> Organic First
            </span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
