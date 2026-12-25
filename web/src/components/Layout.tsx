import React, { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ArrowLeft, Bell, CalendarCheck2, ChevronDown, Home, Leaf, Map, Mic, Store } from 'lucide-react';
import { BACK, goBack, useBack } from '../back';
import { useI18n } from '../i18n';
import type { Farm, Language, User } from '../types';
import { VoiceDrawer } from './VoiceDrawer';

export function Layout({
  children,
  user,
  farm,
  showMenu,
  unreadAlerts,
}: {
  children: React.ReactNode;
  user: User;
  farm: Farm | null;
  /** Off while choosing or setting up a farm, so there is only one thing to do */
  showMenu: boolean;
  unreadAlerts: number;
}) {
  const { lang, setLang, t } = useI18n();
  const [voiceOpen, setVoiceOpen] = useState(false);
  const { pathname } = useLocation();
  useBack(BACK.overlay, voiceOpen, () => setVoiceOpen(false));
  const adding = pathname === '/new';
  const title = adding ? t('newFarm') : pathname === '/farms' || !farm ? t('appName') : farm.name;

  const menu = showMenu && !adding && pathname !== '/farms';

  const navItems = [
    { to: '/', label: t('home'), icon: Home },
    { to: '/map', label: t('map'), icon: Map },
    { to: '/plan', label: t('plan'), icon: CalendarCheck2 },
    { to: '/health', label: t('health'), icon: Leaf },
    { to: '/harvest', label: t('harvest'), icon: Store },
  ];

  return (
    <div className="min-h-screen bg-farm-bg pb-28">
      <header className="sticky top-0 z-[1000] border-b border-farm-border bg-white pt-safe">
        <div className="mx-auto flex max-w-2xl items-center gap-2 px-4 py-2">
          {pathname !== '/' && (
            <button type="button" onClick={goBack} aria-label={t('back')} className="-ml-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full active:bg-green-100">
              <ArrowLeft className="h-7 w-7" />
            </button>
          )}
          <Link to="/farms" aria-label={t('myFarms')} className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2">
            {pathname === '/' && <img src="/icon.svg" alt="" className="h-9 w-9 rounded-xl" />}
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-lg font-extrabold leading-tight">
                <span className="truncate">{title}</span> <ChevronDown className="h-5 w-5 shrink-0" />
              </span>
              {user.is_demo && <span className="block text-sm leading-tight text-amber-800">{t('demo')}</span>}
            </span>
          </Link>
          <select
            aria-label={t('language')}
            value={lang}
            onChange={(e) => setLang(e.target.value as Language)}
            className="h-11 rounded-full border border-farm-border bg-white px-2 text-base font-semibold"
          >
            <option value="en">EN</option>
            <option value="gu">ગુજ</option>
            <option value="hi">हिं</option>
          </select>
          {menu && (
            <button
              type="button"
              onClick={() => setVoiceOpen(true)}
              aria-label={t('speak')}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-farm-primary text-white active:scale-95"
            >
              <Mic className="h-6 w-6" />
            </button>
          )}
          <NavLink to="/alerts" aria-label={`${t('alerts')} ${unreadAlerts || ''}`} className="relative flex h-11 w-11 items-center justify-center">
            <Bell className={`h-6 w-6 ${unreadAlerts > 0 ? 'ring-bell' : ''}`} />
            {unreadAlerts > 0 && (
              <span className="absolute right-0.5 top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-600 px-1 text-xs font-bold text-white">
                {unreadAlerts}
              </span>
            )}
          </NavLink>
        </div>
      </header>

      <main key={pathname} className="page-in mx-auto max-w-2xl px-4 py-4">{children}</main>

      {menu && <nav className="fixed inset-x-0 bottom-0 z-[1000] border-t border-farm-border bg-white pb-safe">
        <div className="mx-auto grid max-w-2xl grid-cols-5 px-2 py-1.5">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-xl text-sm font-semibold ${
                  isActive ? 'bg-green-100 text-farm-primary' : 'text-slate-600'
                }`
              }
            >
              <Icon className={`h-6 w-6 ${(to === '/' ? pathname === '/' : pathname.startsWith(to)) ? 'pop' : ''}`} />
              {label}
            </NavLink>
          ))}
        </div>
      </nav>}

      {voiceOpen && farm && <VoiceDrawer onClose={() => setVoiceOpen(false)} farmId={farm.id} />}
    </div>
  );
}
