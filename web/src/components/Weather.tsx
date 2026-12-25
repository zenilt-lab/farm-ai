import React, { useState } from 'react';
import { ArrowRight, ChevronDown, CloudRain, Flame, Moon, Sun, Sunrise, Sunset } from 'lucide-react';
import { localDay, useI18n } from '../i18n';
import { isHot, isRainy, nextFourParts } from '../weather';
import type { DayPart, EnvSnapshot, WeatherMove } from '../types';

const PART_ICON = { night: Moon, morning: Sunrise, afternoon: Sun, evening: Sunset };

function PartIcon({ part }: { part: DayPart }) {
  const rainy = part.rain_mm >= 1;
  const Icon = rainy ? CloudRain : PART_ICON[part.part];
  return <Icon className={`mx-auto h-8 w-8 ${rainy ? 'text-sky-600' : part.part === 'night' ? 'text-indigo-500' : 'text-amber-500'}`} />;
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
