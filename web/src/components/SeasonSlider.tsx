import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { growthOn, phaseText, planDays } from '../growth';
import { localDay, useI18n } from '../i18n';
import type { Farm, SeasonPlan } from '../types';
import { FarmScene } from './FarmScene';
import { JobIcon } from './Jobs';
import { SOIL_COLOR } from './LandCheck';

const DAY_MS = 86_400_000;
const WHOLE_SEASON_MS = 9000;
const MORNING = { sun: { height: 40, direction: 140, across: 0.35 }, rain: 0, cloud: 0.2, fog: false, windy: false } as const;

const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * DAY_MS).toISOString().slice(0, 10);

/** Drag through the season: the crop grows, and each job shows up on its day */
export function SeasonSlider({ farm, plan }: { farm: Farm; plan: SeasonPlan }) {
  const { t, lang, day } = useI18n();
  const jobs = plan.tasks.filter((x) => x.status !== 'skipped').sort((a, b) => a.due_date.localeCompare(b.due_date));
  const dayOf = (date: string) => Math.round((Date.parse(date) - Date.parse(plan.sowing_date)) / DAY_MS);
  const first = Math.min(0, ...jobs.map((x) => dayOf(x.due_date)));
  const last = Math.max(planDays(plan), ...jobs.map((x) => dayOf(x.due_date)));
  const now = Math.min(last, Math.max(first, dayOf(localDay())));

  const [at, setAt] = useState(now);
  const [playing, setPlaying] = useState(false);
  const place = useRef(at);
  place.current = at;

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (place.current >= last) setPlaying(false);
      else setAt(place.current + 1);
    }, WHOLE_SEASON_MS / (last - first));
    return () => clearInterval(timer);
  }, [playing, first, last]);

  const play = () => {
    if (!playing && at >= last) setAt(first);
    setPlaying(!playing);
  };

  const date = addDays(plan.sowing_date, at);
  const growth = growthOn(plan, date);
  const here = jobs.filter((x) => x.due_date === date);
  const shown = here.length ? here : jobs.filter((x) => x.due_date > date).slice(0, 1);

  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl">
        <FarmScene
          plots={[{ id: plan.id, cropId: plan.crop_id, growth, name: plan.crop_name }]}
          sky={MORNING}
          soil={SOIL_COLOR[farm.soil_type as keyof typeof SOIL_COLOR] ?? '#7A5C45'}
        />
        <div className="absolute left-2 top-2 rounded-full bg-white/95 px-3 py-1 text-base font-extrabold">
          {day(date)} · {at < 0 ? t('beforeSowing') : t('dayNumber', { n: at })}
        </div>
      </div>

      <div className="mt-2 flex items-center gap-3">
        <button type="button" onClick={play} aria-label={t(playing ? 'stopReading' : 'playSeason')} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-farm-primary text-white active:scale-95">
          {playing ? <Pause className="h-6 w-6 fill-current" /> : <Play className="ml-0.5 h-6 w-6 fill-current" />}
        </button>
        <div className="relative flex-1">
          <input
            type="range"
            min={first}
            max={last}
            value={at}
            aria-label={t('slideSeason')}
            aria-valuetext={day(date)}
            onChange={(e) => {
              setPlaying(false);
              setAt(Number(e.target.value));
            }}
            className="season-range w-full"
            style={{ '--done': `${((at - first) / (last - first)) * 100}%` } as React.CSSProperties}
          />
          <div aria-hidden className="pointer-events-none absolute inset-x-[14px] bottom-0 h-2">
            {jobs.map((x) => (
              <span
                key={x.id}
                className={`absolute h-2 w-2 -translate-x-1/2 rounded-full ${x.status === 'done' ? 'bg-farm-primary' : 'bg-orange-500'}`}
                style={{ left: `${((dayOf(x.due_date) - first) / (last - first)) * 100}%` }}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="mt-2 min-h-[5.5rem]">
        <p className="text-base font-semibold">{t(phaseText(plan.crop_id, growth.phase))}</p>
        {shown.map((x) => (
          <div key={x.id} className="mt-1 flex items-center gap-2 text-base">
            <JobIcon category={x.category} small />
            <span>{!here.length && <span className="text-farm-muted">{t('nextWork')}, {day(x.due_date)}: </span>}<b>{x.title_i18n[lang] || x.title}</b></span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between text-sm text-farm-muted">
        <span>{t('slideSeason')}</span>
        {at !== now && <button type="button" onClick={() => { setPlaying(false); setAt(now); }} className="min-h-[44px] px-2 text-base font-bold text-farm-primary">{t('today')}</button>}
      </div>
    </div>
  );
}
