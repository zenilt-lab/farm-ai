import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, CloudLightning, CloudRain, Flame, Maximize2, PartyPopper, Square, Sun, Volume2, X } from 'lucide-react';
import { BACK, useBack } from '../back';
import { CROP_NAMES } from '../crops';
import type { LatLng } from '../geo';
import { dangerText } from '../dangers';
import type { Tap, WorldFarm, WorldPlot } from '../farm3d/world';
import { cropsToDraw, growthNow, phaseText } from '../growth';
import { localDay, useI18n } from '../i18n';
import { skyColors, skyNow, skyOn, skyWord, useLiveSky } from '../sky';
import { sunAt, sunTimes } from '../sun';
import { isHarvested } from '../stages';
import type { Farm, PlanTask, SeasonPlan } from '../types';
import { installVoice, speak, stopSpeaking } from '../voice';
import { dangersOf, isHot, isRainy, nextFourParts } from '../weather';
import { Farm3D } from './Farm3D';
import { FarmScene, type Cheer, type ScenePlot } from './FarmScene';
import { comingJobs, dueJobs, useAmount } from './Jobs';
import { SOIL_COLOR } from './LandCheck';

const MOST_PLOTS = 4;
const MOST_PLOTS_3D = 8;
const VIEW = 'farm_view'; // '3d' or '2d' when the farmer chose, 'slow' when this phone could not keep up
const BUBBLE_MS = 12_000;
const WINDY_KMH = 20;
const SIGN_LETTERS = 10;

const startsIn3D = () => {
  const saved = localStorage.getItem(VIEW);
  if (saved) return saved === '3d';
  return ((navigator as { deviceMemory?: number }).deviceMemory ?? 4) > 2;
};

interface Bubble {
  text: string;
  x: number;
  who: number | 'farmer' | null;
  /** Work of this crop that can be finished right here */
  job?: PlanTask;
}

/**
 * The farmer's own field as a moving 3D world, or as a simple picture on weaker phones.
 * A crop tells how it is doing, and one button reads out the day.
 */
export function LivingFarm({
  farm,
  plans,
  cheer,
  onFinish,
}: {
  farm: Farm;
  plans: SeasonPlan[];
  /** Shown for a moment after a job is finished */
  cheer: { kind: Exclude<Cheer, null>; done: number; total: number } | null;
  onFinish: (job: PlanTask) => Promise<void>;
}) {
  const { t, lang, day } = useI18n();
  const amount = useAmount();
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const [in3D, setIn3D] = useState(startsIn3D);
  const [full, setFull] = useState(false);
  const [picked, setPicked] = useState<string | null>(null); // a day of the forecast, only in the big view
  const [finishing, setFinishing] = useState<'busy' | 'failed' | null>(null);
  const [reading, setReading] = useState(false);
  const [noVoice, setNoVoice] = useState(false);
  const speech = useRef(0);
  const [, setMinute] = useState(0);

  const today = localDay();
  const title = (task: PlanTask) => task.title_i18n[lang] || task.title;
  const solid = in3D && farm.boundary_geojson.length > 2;
  const crops = cropsToDraw(plans, today, solid ? MOST_PLOTS_3D : MOST_PLOTS);
  const live = useLiveSky(farm, solid);
  const dangers = dangersOf(farm, plans);
  const now = dangers && nextFourParts(farm.env_snapshot, today)[0]; // no fresh forecast: only the clock decides the sky
  const clock = new Date();

  useEffect(() => {
    const tick = () => !document.hidden && setMinute((n) => n + 1); // the sun moves on
    const timer = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick); // opened again hours later: the right sky at once
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  useEffect(() => stopSpeaking, []);
  useEffect(() => {
    if (!bubble) return;
    const timer = setTimeout(() => setBubble(null), BUBBLE_MS);
    return () => clearTimeout(timer);
  }, [bubble]);
  useEffect(() => {
    setBubble(null);
    setReading(false);
    stopSpeaking();
  }, [lang, cheer]);

  useBack(BACK.overlay, full, () => setFull(false));
  useEffect(() => {
    if (!full) return setPicked(null);
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, [full]);

  const say = (text: string) => {
    const mine = ++speech.current;
    const finished = () => {
      if (speech.current === mine) setReading(false); // the end of older speech can arrive late
    };
    speak(text, lang, finished)
      .then((spoken) => {
        setNoVoice(!spoken);
        if (!spoken) finished();
      })
      .catch(() => {
        setNoVoice(true);
        finished();
      });
  };

  const plots: ScenePlot[] = crops.map((plan) => {
    const jobs = dueJobs(plan.tasks);
    const plot = farm.plots.find((p) => p.id === plan.plot_id)?.name;
    const watering = jobs.filter((x) => x.category === 'watering');
    return {
      id: plan.id,
      cropId: plan.crop_id,
      growth: growthNow(plan, today),
      label: crops.length > 1 ? (plot ?? t('wholeFarm')).split(/\s[—–-]\s/)[0].slice(0, SIGN_LETTERS).replace(/[\s—,-]+$/, '') : undefined,
      name: [plot, CROP_NAMES[plan.crop_id]?.[lang] ?? plan.crop_name].filter(Boolean).join(', '),
      thirsty: watering.some((x) => x.due_date < today),
      badge: watering.length ? 'water' : jobs.length ? 'work' : undefined,
    };
  });

  const cropName = (plan: SeasonPlan) => CROP_NAMES[plan.crop_id]?.[lang] ?? plan.crop_name;

  const talk = (id: number, x: number) => {
    const plan = crops.find((p) => p.id === id);
    if (!plan) return;
    const { phase, day: age } = growthNow(plan, picked ?? today);
    const jobs = picked ? plan.tasks.filter((x) => x.status === 'pending' && x.due_date === picked) : dueJobs(plan.tasks);
    const thirsty = !picked && jobs.some((x) => x.category === 'watering' && x.due_date < today);
    const text = [
      phase === 'bare' || phase === 'over' ? t('talkName', { crop: cropName(plan) }) : t('talkAge', { crop: cropName(plan), n: age }),
      thirsty ? t('talkThirsty') : t(isHarvested(plan) ? 'phaseCut' : phaseText(plan.crop_id, phase)),
      jobs.length ? `${day(picked ?? today)}: ${jobs.map(title).join(', ')}.` : phase === 'over' || picked ? '' : t('talkNoJob'),
    ].filter(Boolean).join(' ');
    tell({ text, x, who: id, job: picked ? undefined : jobs[0] });
  };

  const tell = (words: Bubble) => {
    setReading(false);
    setFinishing(null);
    setBubble(words);
    say(words.text);
  };

  const finish = async (job: PlanTask) => {
    setFinishing('busy');
    try {
      await onFinish(job);
      setFinishing(null);
      setBubble(null);
    } catch {
      setFinishing('failed');
    }
  };

  const readDay = () => {
    if (reading) {
      stopSpeaking();
      setReading(false);
      return;
    }
    const tasks = plans.flatMap((p) => p.tasks).sort((a, b) => a.due_date.localeCompare(b.due_date));
    const jobs = dueJobs(tasks);
    const next = comingJobs(tasks)[0];
    const lines = [
      farm.name,
      jobs.length ? t('todayTasks') : t('noWork'),
      ...jobs.map((task, i) => `${jobs.length > 1 ? `${i + 1}. ` : ''}${title(task)}. ${amount(task).join(', ')}`),
      ...(dangers ?? []).map((d) => {
        const words = dangerText(d, lang, today);
        return `${words.title}. ${words.body}`;
      }),
      dangers?.length === 0 ? t('noDanger') : '',
      next ? `${t('nextWork')}: ${day(next.due_date)}, ${title(next)}` : '',
    ];
    setBubble(null);
    setPicked(null);
    setReading(true);
    say(lines.filter(Boolean).join('. '));
  };

  const has = (...kinds: string[]) => farm.landmarks.some((l) => kinds.includes(l.kind));
  const at: LatLng = [farm.latitude, farm.longitude];
  const minute = Math.floor(clock.getTime() / 60_000);
  const { rise, set } = sunTimes(clock.getTime(), at);
  const oClock = (ms: number) => new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  const sunText = clock.getTime() < rise ? t('sunRises', { time: oClock(rise) }) : clock.getTime() < set ? t('sunSets', { time: oClock(set) }) : t('sunRises', { time: oClock(sunTimes(clock.getTime() + 86_400_000, at).rise) });
  const windKmh = dangers ? farm.env_snapshot.current?.wind_kmh ?? 0 : 0;
  const days = dangers ? (farm.env_snapshot.forecast_5d ?? []).filter((d) => d.date > today) : [];
  const pickedDay = days.find((d) => d.date === picked);

  const sky = useMemo(() => (pickedDay ? skyOn(pickedDay, farm) : skyNow(sunAt(minute * 60_000, at), live, now, windKmh)), [pickedDay, minute, live, now?.rain_mm, windKmh]);
  const worldFarm: WorldFarm = {
    border: farm.boundary_geojson,
    soil: SOIL_COLOR[farm.soil_type as keyof typeof SOIL_COLOR] ?? '#7A5C45',
    land: farm.plots.map((p) => ({ id: p.id, border: p.boundary_geojson })),
    places: farm.landmarks.map((l) => ({ kind: l.kind, at: [l.latitude, l.longitude] })),
  };
  const worldPlots: WorldPlot[] = crops.map((plan, i) => {
    const border = farm.plots.find((p) => p.id === plan.plot_id)?.boundary_geojson;
    const jobs = plan.tasks.filter((x) => x.status === 'pending' && x.due_date === picked);
    return {
      id: plan.id,
      cropId: plan.crop_id,
      growth: growthNow(plan, picked ?? today),
      border: border && border.length > 2 ? border : farm.boundary_geojson,
      thirsty: !picked && !!plots[i].thirsty,
      badge: picked ? (jobs.some((x) => x.category === 'watering') ? 'water' : jobs.length ? 'work' : undefined) : plots[i].badge,
      sign: plots[i].label,
    };
  });

  const onTap = (tap: Tap, x: number) => {
    if (tap.kind === 'crop') return talk(tap.id, x);
    if (tap.kind === 'farmer') {
      const jobs = dueJobs(plans.flatMap((p) => p.tasks));
      if (!reading) readDay();
      return setBubble({ text: `${t('farmerHello')} ${jobs.length ? `${t('todayTasks')}: ${jobs.map(title).join(', ')}.` : t('noWork')}`, x, who: 'farmer' });
    }
    if (tap.kind === 'sky') return tell({ text: pickedDay ? skyText : `${skyText.replace(/\.$/, '')}. ${sunText}`, x, who: null });
    const name = tap.kind === 'place' ? farm.landmarks[tap.index]?.label : t('emptyPlot', { name: farm.plots.find((p) => p.id === tap.plotId)?.name ?? t('plot') });
    if (name) tell({ text: name, x, who: null });
  };

  const dayText = (d: (typeof days)[number]) =>
    `${day(d.date)}: ${Math.round(d.temp_max_c ?? 0)}°, ${d.storm ? t('skyStorm') : isRainy(d) ? `${t('rain')} ${Math.round(d.rain_mm)} mm` : t('noRain')}`;
  const nowText = live ? `${Math.round(live.temp)}° ${t(skyWord(live))}` : now ? `${now.temp_c}° ${now.rain_mm >= 1 ? t('skyRain') : t('noRain')}` : '';
  const skyText = (pickedDay ? dayText(pickedDay) : nowText ? `${t('skyNow')}: ${nowText}` : t('weatherSample')) + (!pickedDay && dangers?.length === 0 ? `. ${t('noDanger')}` : '');

  const choose = (view: '3d' | '2d') => {
    localStorage.setItem(VIEW, view);
    setIn3D(view === '3d');
    setFull(false);
  };
  const weak = () => {
    localStorage.setItem(VIEW, 'slow');
    setIn3D(false);
    setFull(false);
  };

  const simple = (
    <FarmScene
      plots={plots}
      sky={{ ...sky, windy: windKmh >= WINDY_KMH }}
      soil={worldFarm.soil}
      water={{ well: has('well', 'borewell'), pond: has('pond', 'water', 'river', 'canal', 'tank') }}
      cheer={cheer?.kind}
      onTap={(plot, x) => talk(plot.id, x)}
    />
  );
  const [skyTop, skyLow] = skyColors(sky);
  const hearButton = (
    <button type="button" onClick={readDay} className="farm-btn-primary w-full text-lg">
      {reading ? <Square className="h-5 w-5 fill-current" /> : <Volume2 className="h-7 w-7" />} {t(reading ? 'stopReading' : 'hearToday')}
    </button>
  );
  const round = 'flex h-12 w-12 items-center justify-center rounded-full bg-white/95 text-farm-primary-dark shadow-lg active:scale-95';

  return (
    <section className="farm-card overflow-hidden" aria-label={t('yourField')}>
      <div
        className={full ? 'fixed inset-0 z-[1400]' : solid ? 'relative aspect-[360/290]' : 'relative'}
        style={solid ? { background: `linear-gradient(${skyTop}, ${skyLow})`, transition: 'background .6s' } : undefined}
      >
        {solid ? (
          <Farm3D
            farm={worldFarm}
            plots={worldPlots}
            sky={sky}
            free={full}
            talking={reading ? 'farmer' : bubble?.who ?? null}
            cheer={cheer?.kind ?? null}
            onTap={onTap}
            onSlow={() => localStorage.getItem(VIEW) !== '3d' && weak()}
            onFail={weak}
          >
            {!full && simple}
          </Farm3D>
        ) : (
          simple
        )}

        {full && (
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-2 p-3 pt-safe">
            <button type="button" onClick={() => setFull(false)} aria-label={t('close')} className={`${round} pointer-events-auto mt-3 shrink-0`}>
              <X className="h-7 w-7" />
            </button>
            <button type="button" onClick={() => tell({ text: skyText, x: 50, who: null })} className="pointer-events-auto mt-3 min-h-[48px] flex-1 rounded-full bg-white/95 px-4 text-left text-base font-extrabold shadow-lg">
              {pickedDay ? dayText(pickedDay) : nowText ? `${t(live ? 'liveNow' : 'skyNow')}: ${nowText}` : t('weatherSample')}
            </button>
          </div>
        )}
        {solid && !full && (
          <>
            {live && <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-white/90 px-3 py-1 text-sm font-bold">{t('liveNow')}: {nowText}</span>}
            <button type="button" onClick={() => setFull(true)} className="absolute bottom-2 right-2 flex min-h-[44px] items-center gap-2 rounded-full bg-white/95 px-4 text-base font-bold shadow-lg active:scale-95">
              <Maximize2 className="h-5 w-5" /> {t('openBig')}
            </button>
          </>
        )}

        <AnimatePresence>
          {cheer ? (
            <motion.div
              key="cheer"
              role="status"
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 18 }}
              className={`absolute inset-x-4 flex items-center justify-center gap-2 rounded-2xl bg-white/95 p-3 text-center text-lg font-extrabold shadow-lg ${full ? 'top-24' : 'top-4'}`}
            >
              <PartyPopper className="h-7 w-7 shrink-0 text-amber-600" /> {t('wellDone', { n: cheer.done, total: cheer.total })}
            </motion.div>
          ) : bubble ? (
            <motion.div
              key={bubble.text}
              initial={{ opacity: 0, y: 14, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0 }}
              className={`absolute inset-x-3 rounded-2xl bg-white text-base font-semibold leading-snug shadow-lg ${full ? 'top-24' : 'top-2'}`}
            >
              <button
                type="button"
                onClick={() => {
                  setBubble(null);
                  setReading(false);
                  stopSpeaking();
                }}
                className="w-full px-4 py-2.5 text-left"
              >
                {bubble.text}
              </button>
              {bubble.job && (
                <div className="px-3 pb-3">
                  <button type="button" disabled={finishing === 'busy'} onClick={() => void finish(bubble.job!)} className="farm-btn-primary w-full">
                    <Check className="h-6 w-6 shrink-0" /> {finishing === 'busy' ? t('saving') : `${t('done')}: ${title(bubble.job)}`}
                  </button>
                  {finishing === 'failed' && <p className="pt-1 text-base text-red-700">{t('tryAgain')}</p>}
                </div>
              )}
              <span className="absolute -bottom-1.5 h-4 w-4 -translate-x-1/2 rotate-45 bg-white" style={{ left: `${Math.min(92, Math.max(8, bubble.x))}%` }} />
            </motion.div>
          ) : null}
        </AnimatePresence>

        {full && (
          <div className="absolute inset-x-0 bottom-0 space-y-2 p-3 pb-safe">
            {days.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label={t('next5')}>
                {[null, ...days].map((d) => {
                  const Icon = !d ? null : d.storm ? CloudLightning : isRainy(d) ? CloudRain : isHot(d) ? Flame : Sun;
                  const on = picked === (d?.date ?? null);
                  return (
                    <button
                      key={d?.date ?? 'now'}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        setPicked(d?.date ?? null);
                        setBubble(null);
                      }}
                      className={`flex min-h-[56px] shrink-0 flex-col items-center justify-center rounded-2xl px-4 text-base font-bold shadow-lg active:scale-95 ${on ? 'bg-farm-primary text-white' : 'bg-white/95'}`}
                    >
                      {d ? day(d.date) : t('skyNow')}
                      {d && Icon && <span className="flex items-center gap-1 text-sm"><Icon className="h-5 w-5" /> {Math.round(d.temp_max_c ?? 0)}°</span>}
                    </button>
                  );
                })}
              </div>
            )}
            {hearButton}
            <p className="rounded-full bg-white/80 px-3 py-1 text-center text-sm font-semibold">{t('turnHint')}</p>
          </div>
        )}
      </div>
      <div className="space-y-2 p-3">
        {!full && hearButton}
        {noVoice && (
          <button type="button" onClick={installVoice} className="w-full rounded-2xl bg-amber-100 px-4 py-3 text-left text-base text-amber-900">{t('addVoice')}</button>
        )}
        <div className="flex items-center justify-between gap-2 text-sm text-farm-muted">
          <span>{t('sceneNote')}</span>
          {farm.boundary_geojson.length > 2 && (
            <button type="button" onClick={() => choose(in3D ? '2d' : '3d')} className="min-h-[44px] shrink-0 rounded-full border border-farm-border px-3 text-base font-bold text-farm-primary">
              {t(in3D ? 'simpleView' : 'view3D')}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
