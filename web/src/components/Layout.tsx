import React, { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { CalendarCheck2, Home, Leaf, Map, Mic, Sprout } from 'lucide-react';
import { useI18n } from '../i18n';
import type { AreaUnit, Language, User } from '../types';
import { VoiceDrawer } from './VoiceDrawer';

export function Layout({
  children,
  user,
  farmId,
  unreadAlerts = 0,
}: {
  children: React.ReactNode;
  user: User;
  farmId: number | null;
  unreadAlerts?: number;
}) {
  const { lang, setLang, unit, setUnit, t } = useI18n();
  const [voiceOpen, setVoiceOpen] = useState(false);

  const navItems = [
    { to: '/', label: t('home'), icon: Home },
    { to: '/map', label: t('map'), icon: Map },
    { to: '/plan', label: t('plan'), icon: CalendarCheck2 },
    { to: '/health', label: t('health'), icon: Leaf },
    { to: '/harvest', label: t('harvest'), icon: Sprout },
  ];

  return (
    <div className="min-h-screen bg-farm-bg pb-24">
      <header className="sticky top-0 z-30 border-b border-farm-border bg-white/95 backdrop-blur pt-safe">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <img src="/icon.svg" alt="FARM AI" className="h-9 w-9 rounded-xl shadow-sm" />
            <div>
              <div className="flex items-center gap-1.5 text-sm font-extrabold tracking-tight text-farm-primary-dark">
                FARM AI
                {user.is_demo && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                    DEMO
                  </span>
                )}
              </div>
              <div className="text-[11px] text-farm-muted">{user.name}</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              aria-label="Area unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value as AreaUnit)}
              className="rounded-full border border-farm-border bg-farm-bg px-2.5 py-1 text-[11px] font-semibold text-farm-primary-dark"
            >
              <option value="bigha">Bigha</option>
              <option value="acre">Acre</option>
              <option value="ha">Ha</option>
            </select>
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => setLang(e.target.value as Language)}
              className="rounded-full border border-farm-border bg-farm-bg px-2.5 py-1 text-[11px] font-semibold text-farm-primary-dark"
            >
              <option value="en">EN</option>
              <option value="gu">ગુજરાતી</option>
              <option value="hi">हिन्दी</option>
            </select>
            <NavLink
              to="/alerts"
              className="relative rounded-full border border-farm-border bg-white px-2.5 py-1 text-[11px] font-bold text-farm-primary-dark"
            >
              {t('alerts')}
              {unreadAlerts > 0 && (
                <span className="ml-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] text-white">
                  {unreadAlerts}
                </span>
              )}
            </NavLink>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-4">{children}</main>

      {/* Floating Local-Language Voice Button */}
      <button
        type="button"
        onClick={() => setVoiceOpen(true)}
        aria-label="Speak to FARM AI"
        className="fixed bottom-20 right-4 z-40 flex h-14 items-center gap-2 rounded-full bg-farm-primary px-4 text-sm font-bold text-white shadow-float transition hover:bg-farm-primary-dark active:scale-95"
      >
        <Mic className="h-5 w-5" />
        <span>{t('speak')}</span>
      </button>

      {/* Bottom Tab Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-farm-border bg-white/95 backdrop-blur pb-safe">
        <div className="mx-auto grid max-w-2xl grid-cols-5 px-2 py-1.5">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-semibold transition ${
                  isActive ? 'bg-green-100 text-farm-primary' : 'text-slate-500 hover:text-farm-primary-dark'
                }`
              }
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      <VoiceDrawer open={voiceOpen} onClose={() => setVoiceOpen(false)} farmId={farmId} />
    </div>
  );
}
