import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { PartyPopper, Square, Volume2 } from 'lucide-react';
import { CROP_NAMES } from '../crops';
import { dangerText } from '../dangers';
import { cropsToDraw, growthNow, phaseText } from '../growth';
import { localDay, useI18n } from '../i18n';
import { isHarvested } from '../stages';
import type { Farm, PlanTask, SeasonPlan } from '../types';
import { installVoice, speak, stopSpeaking } from '../voice';
import { dangersOf, nextFourParts } from '../weather';
import { FarmScene, type Cheer, type ScenePlot } from './FarmScene';
import { comingJobs, dueJobs, useAmount } from './Jobs';
import { SOIL_COLOR } from './LandCheck';

const MOST_PLOTS = 4;
const BUBBLE_MS = 12_000;
const WINDY_KMH = 20;
const SIGN_LETTERS = 10;

/** The farmer's own field as a moving picture. A crop tells how it is doing, and one button reads out the day. */
export function LivingFarm({
  farm,
  plans,
  cheer,
}: {
  farm: Farm;
  plans: SeasonPlan[];
  /** Shown for a moment after a job is finished */
  cheer: { kind: Exclude<Cheer, null>; done: number; total: number } | null;
}) {
  const { t, lang, day } = useI18n();
  const amount = useAmount();
  const [bubble, setBubble] = useState<{ text: string; x: number } | null>(null);
  const [reading, setReading] = useState(false);
  const [noVoice, setNoVoice] = useState(false);
  const speech = useRef(0);
  const [, setMinute] = useState(0);

  const today = localDay();
  const title = (task: PlanTask) => task.title_i18n[lang] || task.title;
  const crops = cropsToDraw(plans, today, MOST_PLOTS);
  const dangers = dangersOf(farm, plans);
  const now = dangers && nextFourParts(farm.env_snapshot, today)[0]; // no fresh forecast: only the clock decides the sky
  const clock = new Date();

  useEffect(() => {
    const timer = setInterval(() => setMinute((n) => n + 1), 5 * 60_000); // the sun moves on
    return () => clearInterval(timer);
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
      label: crops.length > 1 ? (plot ?? t('wholeFarm')).slice(0, SIGN_LETTERS).replace(/[\s—,-]+$/, '') : undefined,
      name: [plot, CROP_NAMES[plan.crop_id]?.[lang] ?? plan.crop_name].filter(Boolean).join(', '),
      thirsty: watering.some((x) => x.due_date < today),
      badge: watering.length ? 'water' : jobs.length ? 'work' : undefined,
    };
  });

  const talk = (scenePlot: ScenePlot, x: number) => {
    const plan = crops.find((p) => p.id === scenePlot.id)!;
    const { phase, day: age } = scenePlot.growth;
    const jobs = dueJobs(plan.tasks);
    const text = [
      phase === 'bare' || phase === 'over'
        ? t('talkName', { crop: CROP_NAMES[plan.crop_id]?.[lang] ?? plan.crop_name })
        : t('talkAge', { crop: CROP_NAMES[plan.crop_id]?.[lang] ?? plan.crop_name, n: age }),
      scenePlot.thirsty ? t('talkThirsty') : t(isHarvested(plan) ? 'phaseCut' : phaseText(plan.crop_id, phase)),
      jobs.length ? t('talkJob', { job: jobs.map(title).join(', ') }) : phase === 'over' ? '' : t('talkNoJob'),
    ].filter(Boolean).join(' ');
    setReading(false);
    setBubble({ text, x });
    say(text);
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
    setReading(true);
    say(lines.filter(Boolean).join('. '));
  };

  const has = (...kinds: string[]) => farm.landmarks.some((l) => kinds.includes(l.kind));

  return (
    <section className="farm-card overflow-hidden" aria-label={t('yourField')}>
      <div className="relative">
        <FarmScene
          plots={plots}
          sky={{ hour: clock.getHours() + clock.getMinutes() / 60, rain: (now?.rain_mm ?? 0) >= 1, windy: !!dangers && (farm.env_snapshot.current?.wind_kmh ?? 0) >= WINDY_KMH }}
          soil={SOIL_COLOR[farm.soil_type as keyof typeof SOIL_COLOR] ?? '#7A5C45'}
          water={{ well: has('well', 'borewell'), pond: has('pond', 'water', 'river', 'canal', 'tank') }}
          cheer={cheer?.kind}
          onTap={talk}
        />
        <AnimatePresence>
          {cheer ? (
            <motion.div
              key="cheer"
              role="status"
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 18 }}
              className="absolute inset-x-4 top-4 flex items-center justify-center gap-2 rounded-2xl bg-white/95 p-3 text-center text-lg font-extrabold shadow-lg"
            >
              <PartyPopper className="h-7 w-7 shrink-0 text-amber-600" /> {t('wellDone', { n: cheer.done, total: cheer.total })}
            </motion.div>
          ) : bubble ? (
            <motion.button
              key={bubble.text}
              type="button"
              onClick={() => {
                setBubble(null);
                stopSpeaking();
              }}
              initial={{ opacity: 0, y: 14, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-x-3 top-2 rounded-2xl bg-white px-4 py-2.5 text-left text-base font-semibold leading-snug shadow-lg"
            >
              {bubble.text}
              <span className="absolute -bottom-1.5 h-4 w-4 -translate-x-1/2 rotate-45 bg-white" style={{ left: `${bubble.x}%` }} />
            </motion.button>
          ) : null}
        </AnimatePresence>
      </div>
      <div className="space-y-2 p-3">
        <button type="button" onClick={readDay} className="farm-btn-primary w-full text-lg">
          {reading ? <Square className="h-5 w-5 fill-current" /> : <Volume2 className="h-7 w-7" />} {t(reading ? 'stopReading' : 'hearToday')}
        </button>
        {noVoice && (
          <button type="button" onClick={installVoice} className="w-full rounded-2xl bg-amber-100 px-4 py-3 text-left text-base text-amber-900">{t('addVoice')}</button>
        )}
        <p className="text-center text-sm text-farm-muted">{t('sceneNote')}</p>
      </div>
    </section>
  );
}
