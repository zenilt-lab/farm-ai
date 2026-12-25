import React, { useState } from 'react';
import { ArrowRight, Check, ChevronDown, CloudLightning, CloudRain, Droplets, Flame, Moon, ShieldCheck, Snowflake, SprayCan, Sun, Sunrise, Sunset, Wheat, Wind, X } from 'lucide-react';
import { dangerText, goodDays, type Danger, type DangerKind } from '../dangers';
import { localDay, useI18n } from '../i18n';
import { isHot, isRainy, nextFourParts } from '../weather';
import type { DayPart, EnvSnapshot, WeatherMove } from '../types';

const PART_ICON = { night: Moon, morning: Sunrise, afternoon: Sun, evening: Sunset };

function PartIcon({ part }: { part: DayPart }) {
  const rainy = part.rain_mm >= 1;
  const Icon = rainy ? CloudRain : PART_ICON[part.part];
  return <Icon className={`mx-auto h-8 w-8 ${rainy ? 'bob' : part.part === 'afternoon' ? 'slow-turn' : ''} ${rainy ? 'text-sky-600' : part.part === 'night' ? 'text-indigo-500' : 'text-amber-500'}`} />;
}

export function WeatherCard({ env }: { env: Partial<EnvSnapshot> }) {
  const { t, day, clock } = useI18n();
  if (env.data_label !== 'LIVE' || !env.fetched_at) {
    return <div className="farm-card p-4 text-base text-farm-muted">{t('weatherSample')}</div>;
  }
  return (
    <section className="farm-card p-4">
      <div className="grid grid-cols-4 gap-1 text-center">
        {nextFourParts(env, localDay()).map((p) => (
          <div key={p.date + p.part}>
            <div className="text-sm font-semibold">{t(p.part)}</div>
            <PartIcon part={p} />
            <div className="text-lg font-extrabold">{p.temp_c}°</div>
            <div className={`text-sm ${p.rain_mm >= 1 ? 'font-bold text-sky-700' : 'text-farm-muted'}`}>
              {p.rain_mm >= 1 ? `${Math.round(p.rain_mm)} mm` : t('noRain')}
            </div>
          </div>
        ))}
      </div>
      <GoodDays env={env} />
      <details className="group mt-2">
        <summary className="flex items-center justify-between py-1 text-base font-semibold text-farm-primary">
          {t('next5')} <ChevronDown className="h-5 w-5 transition group-open:rotate-180" />
        </summary>
        {(env.forecast_5d ?? []).map((d) => (
          <div key={d.date} className="flex items-center justify-between py-1.5 text-base">
            <span>{day(d.date)}</span>
            <span className="flex items-center gap-2 font-semibold">
              {isRainy(d) && <CloudRain className="h-5 w-5 text-sky-600" />}
              {isHot(d) && <Flame className="h-5 w-5 text-red-600" />}
              {Math.round(d.temp_max_c ?? 0)}° · {d.rain_mm >= 1 ? `${Math.round(d.rain_mm)} mm ${t('rain')}` : t('noRain')}
            </span>
          </div>
        ))}
        <p className="pt-1 text-sm text-farm-muted">{t('weatherAt', { time: clock(env.fetched_at) })}</p>
      </details>
    </section>
  );
}

const DANGER_ICON: Record<DangerKind, typeof Sun> = {
  storm: CloudLightning, harvestRain: CloudRain, heavyRain: CloudRain, cold: Snowflake, wind: Wind, heat: Flame, rain: CloudRain,
};
const SERIOUS: DangerKind[] = ['storm', 'harvestRain', 'heavyRain', 'cold'];

/** What the weather of the next five days can do to this farm, and what to do about it */
export function DangerCards({ dangers }: { dangers: Danger[] | null }) {
  const { t, lang } = useI18n();
  if (!dangers) return null; // no fresh forecast: better silent than wrong
  if (!dangers.length) {
    return (
      <div className="flex items-center gap-3 rounded-2xl bg-green-100 p-4 text-base font-semibold text-farm-primary-dark">
        <ShieldCheck className="h-7 w-7 shrink-0 text-farm-primary" /> {t('noDanger')}
      </div>
    );
  }
  return (
    <section className="space-y-2" aria-label={t('weather')}>
      {dangers.map((d) => {
        const Icon = DANGER_ICON[d.kind];
        const { title, body } = dangerText(d, lang, localDay());
        const serious = SERIOUS.includes(d.kind) && (d.likely || d.kind === 'storm');
        return (
          <div key={d.kind + d.from} className={`flex gap-3 rounded-2xl border-2 p-4 ${serious ? 'border-red-400 bg-red-50' : 'border-amber-300 bg-amber-50'}`}>
            <Icon className={`h-9 w-9 shrink-0 ${serious ? 'text-red-600' : 'text-amber-700'}`} />
            <div>
              <h2 className="text-lg font-extrabold leading-snug">{title}</h2>
              <p className="text-base">{body}</p>
            </div>
          </div>
        );
      })}
    </section>
  );
}

const WORK = [['spray', SprayCan, 'spraying'], ['water', Droplets, 'watering'], ['cut', Wheat, 'cutting']] as const;

function GoodDays({ env }: { env: Partial<EnvSnapshot> }) {
  const { t, day } = useI18n();
  return (
    <table className="mt-3 w-full border-t border-farm-border text-center text-base">
      <caption className="pt-3 text-left text-lg font-bold">{t('goodDays')}</caption>
      <thead>
        <tr>
          <td />
          {WORK.map(([key, Icon, name]) => (
            <th key={key} scope="col" className="py-1 text-sm font-semibold">
              <Icon className="mx-auto h-6 w-6 text-farm-primary" /> {t(name)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {goodDays(env.forecast_5d ?? [], localDay()).map((d) => (
          <tr key={d.date}>
            <th scope="row" className="py-1.5 text-left font-normal">{day(d.date)}</th>
            {WORK.map(([key]) => (
              <td key={key}>
                {d[key] ? (
                  <Check aria-label={t('yes')} className="mx-auto h-7 w-7 rounded-full bg-green-100 p-1 text-farm-primary" />
                ) : (
                  <X aria-label={t('no')} className="mx-auto h-7 w-7 rounded-full bg-red-100 p-1 text-red-600" />
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Shows which jobs should wait. Dates change only when the farmer agrees. */
export function WeatherWarning({ moves, onAccept }: { moves: WeatherMove[]; onAccept: () => Promise<void> }) {
  const { t, lang, day } = useI18n();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  if (!moves.length) {
    return state === 'done' ? (
      <div role="status" className="rounded-2xl bg-green-100 p-4 text-base font-semibold">{t('jobsMoved')}</div>
    ) : null;
  }
  const accept = async () => {
    setState('busy');
    try {
      await onAccept();
      setState('done');
    } catch {
      setState('failed');
    }
  };
  return (
    <section className="space-y-3 rounded-2xl border-2 border-amber-400 bg-amber-50 p-4">
      <div className="flex items-center gap-3">
        <CloudRain className="h-9 w-9 shrink-0 text-amber-700" />
        <div>
          <div className="text-lg font-extrabold">{moves[0].reason}</div>
          <div className="text-base">{t('jobsShouldWait', { n: moves.length })}</div>
        </div>
      </div>
      {moves.map((m) => (
        <div key={m.task_id} className="text-base">
          <div className="font-semibold">{m.title_i18n[lang] || m.title_i18n.en}</div>
          <div className="flex items-center gap-1.5 text-farm-muted">
            {day(m.from)} <ArrowRight className="h-4 w-4" /> <b className="text-farm-primary-dark">{day(m.to)}</b>
          </div>
        </div>
      ))}
      {state === 'failed' && <p className="text-base text-red-700">{t('tryAgain')}</p>}
      <button type="button" disabled={state === 'busy'} onClick={() => void accept()} className="farm-btn-primary w-full">
        {t(state === 'busy' ? 'saving' : 'moveJobs')}
      </button>
    </section>
  );
}
