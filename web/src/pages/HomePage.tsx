import React from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarCheck2,
  CloudRain,
  Droplets,
  FlaskConical,
  Leaf,
  MapPin,
  Sprout,
  ThermometerSun,
  TrendingUp,
} from 'lucide-react';
import { DataBadge, EmptyState } from '../components/ui';
import { PageReveal, StaggerCard } from '../components/MotionPrimitives';
import { useI18n } from '../i18n';
import type { AlertItem, EnvSnapshot, Farm, SeasonPlan } from '../types';

export function HomePage({
  farm,
  activePlan,
  alerts,
}: {
  farm: Farm | null;
  activePlan: SeasonPlan | null;
  alerts: AlertItem[];
}) {
  const { t, formatArea, lang } = useI18n();

  if (!farm) {
    return (
      <PageReveal className="pt-4">
        <EmptyState
          icon={<MapPin className="h-7 w-7" />}
          title="Welcome to FARM AI"
          body={t('noFarmYet')}
          action={
            <Link to="/map" className="farm-btn-primary">
              {t('mapFarmCta')}
            </Link>
          }
        />
      </PageReveal>
    );
  }

  const env = farm.env_snapshot as EnvSnapshot | undefined;
  const pendingTasks = (activePlan?.tasks || []).filter((tk) => tk.status === 'pending');
  const nextTask = pendingTasks[0];

  const journey = [
    { to: '/map', title: '1. Farm Map', sub: `${formatArea(farm.area_ha)} · ${farm.plots.length} plots`, icon: MapPin, color: 'bg-green-100 text-green-800' },
    { to: '/soil', title: '2. Soil & Water', sub: 'Health Card + weather', icon: FlaskConical, color: 'bg-amber-100 text-amber-800' },
    { to: '/crops', title: '3. Best Crops', sub: 'Top 3 ranked + why', icon: Sprout, color: 'bg-emerald-100 text-emerald-800' },
    { to: '/plan', title: '4. Season Plan', sub: `${pendingTasks.length} pending task(s)`, icon: CalendarCheck2, color: 'bg-sky-100 text-sky-800' },
    { to: '/health', title: '5. Leaf Doctor', sub: 'Organic-first scan', icon: Leaf, color: 'bg-lime-100 text-lime-800' },
    { to: '/harvest', title: '6. Harvest & Mandi', sub: 'Yield & best price', icon: TrendingUp, color: 'bg-yellow-100 text-yellow-900' },
  ];

  return (
    <PageReveal className="space-y-4">
      {/* Hero Farm Summary Card */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-farm-primary to-farm-primary-dark p-5 text-white shadow-float">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-xs font-medium text-green-200">
              {farm.village ? `${farm.village}, ${farm.district}` : farm.state}
            </div>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight">{farm.name}</h1>
          </div>
          <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-bold backdrop-blur">
            {formatArea(farm.area_ha)}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-white/15 p-2.5 backdrop-blur-sm">
            <div className="flex items-center gap-1 text-[11px] text-green-100">
              <ThermometerSun className="h-3.5 w-3.5" /> Temp
            </div>
            <div className="mt-0.5 text-base font-bold">
              {env?.current?.temp_c != null ? `${env.current.temp_c}°C` : '—'}
            </div>
          </div>
          <div className="rounded-2xl bg-white/15 p-2.5 backdrop-blur-sm">
            <div className="flex items-center gap-1 text-[11px] text-green-100">
              <Droplets className="h-3.5 w-3.5" /> Humidity
            </div>
            <div className="mt-0.5 text-base font-bold">
              {env?.current?.humidity_pct != null ? `${env.current.humidity_pct}%` : '—'}
            </div>
          </div>
          <div className="rounded-2xl bg-white/15 p-2.5 backdrop-blur-sm">
            <div className="flex items-center gap-1 text-[11px] text-green-100">
              <CloudRain className="h-3.5 w-3.5" /> Rain
            </div>
            <div className="mt-0.5 text-base font-bold">
              {env?.current?.rain_mm != null ? `${env.current.rain_mm} mm` : '0 mm'}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-green-100">
          <span>
            {env?.data_label === 'LIVE' ? '● Live Open-Meteo feed' : '● Sample / offline weather preview'}
          </span>
          <Link to="/soil" className="underline underline-offset-2 font-semibold text-white">
            View source & 5-day forecast →
          </Link>
        </div>
      </div>

      {/* Next Priority Task */}
      {nextTask && (
        <div className="farm-card p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-farm-primary">
              {t('todayTasks')}
            </span>
            <DataBadge kind="verified" label={t('verifiedRule')} />
          </div>
          <div className="text-base font-bold text-farm-primary-dark">
            {nextTask.title_i18n?.[lang] || nextTask.title}
          </div>
          <p className="mt-1 text-xs text-farm-muted">{nextTask.quantity_text}</p>
          {nextTask.moved_reason && (
            <div className="mt-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-medium text-amber-900">
              {t('movedBecause')}: {nextTask.moved_reason}
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <Link to="/plan" className="farm-btn-primary flex-1 text-sm">
              Open Checklist
            </Link>
            <Link to="/health" className="farm-btn-secondary text-sm">
              Scan Leaf
            </Link>
          </div>
        </div>
      )}

      {/* 6-Step Guided Workflow Grid */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-bold text-farm-primary-dark">Your Season Workflow</h2>
          <span className="text-[11px] text-farm-muted">Soil → Plan → Sell</span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {journey.map((item, idx) => (
            <StaggerCard key={item.to} index={idx}>
              <Link
                to={item.to}
                className="farm-card flex h-full flex-col gap-2 p-3.5 transition hover:border-farm-primary hover:shadow-md active:scale-[0.98]"
              >
                <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${item.color}`}>
                  <item.icon className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-farm-primary-dark">{item.title}</div>
                  <div className="text-[11px] text-farm-muted">{item.sub}</div>
                </div>
              </Link>
            </StaggerCard>
          ))}
        </div>
      </div>

      {/* Recent Alert Preview */}
      {alerts.length > 0 && (
        <div className="farm-card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold">Latest Farm Alert</h3>
            <Link to="/alerts" className="text-xs font-semibold text-farm-primary">
              All ({alerts.length}) →
            </Link>
          </div>
          <div className="text-sm font-semibold text-farm-primary-dark">{alerts[0].title}</div>
          <p className="mt-1 text-xs text-farm-muted">{alerts[0].message}</p>
        </div>
      )}
    </PageReveal>
  );
}
