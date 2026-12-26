import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Haptics, NotificationType } from '@capacitor/haptics';
import { AnimatePresence, motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { CheckCircle2, Store } from 'lucide-react';
import { comingJobs, dueJobs, JobCard, JobRow } from '../components/Jobs';
import { LivingFarm } from '../components/LivingFarm';
import { DangerCards, WeatherCard } from '../components/Weather';
import { CROP_NAMES } from '../crops';
import { useI18n } from '../i18n';
import { api } from '../api';
import { stageNow } from '../stages';
import type { Farm, PlanTask, SeasonPlan } from '../types';
import { dangersOf } from '../weather';

const CHEER_MS = 3500;

/** What to do today, on one farm */
export function HomePage({
  farm,
  plans,
  warning,
  given,
  onReload,
}: {
  farm: Farm;
  plans: SeasonPlan[];
  warning: React.ReactNode;
  /** Jobs from other people's farms */
  given: React.ReactNode;
  onReload: () => Promise<void>;
}) {
  const { t, lang } = useI18n();
  const [cheer, setCheer] = useState<React.ComponentProps<typeof LivingFarm>['cheer']>(null);
  const cheerTimer = useRef(0);
  useEffect(() => () => clearTimeout(cheerTimer.current), []);
  const byDate = (a: PlanTask, b: PlanTask) => a.due_date.localeCompare(b.due_date);
  const tasks = plans.flatMap((p) => p.tasks).sort(byDate);
  const today = dueJobs(tasks);
  const next = comingJobs(tasks)[0];
  const readyToCut = plans.filter((p) => stageNow(p) === 'sell' || today.some((x) => x.plan_id === p.id && ['harvest', 'selling'].includes(x.category)));
  const finished = plans.filter((p) => !stageNow(p));

  const onDone = (task: PlanTask) => {
    const jobs = plans.find((p) => p.id === task.plan_id)?.tasks.filter((x) => x.status !== 'skipped') ?? [];
    setCheer({
      kind: task.category === 'watering' ? 'water' : 'work',
      done: jobs.filter((x) => x.status === 'done' && x.id !== task.id).length + 1,
      total: jobs.length,
    });
    clearTimeout(cheerTimer.current);
    cheerTimer.current = window.setTimeout(() => setCheer(null), CHEER_MS);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (Capacitor.isNativePlatform()) void Haptics.notification({ type: NotificationType.Success }).catch(() => undefined);
  };

  /** From the picture of the farm, without a photo */
  const finish = async (task: PlanTask) => {
    const form = new FormData();
    form.append('completed_by', 'Farmer');
    await api.post(`/tasks/${task.id}/complete`, form);
    onDone(task);
    await onReload();
  };

  const cropName = (p: SeasonPlan) => CROP_NAMES[p.crop_id]?.[lang] ?? p.crop_name;
  const where = (task: PlanTask) => {
    const plan = plans.find((p) => p.id === task.plan_id);
    if (!plan || plans.length < 2) return undefined;
    return `${farm.plots.find((x) => x.id === plan.plot_id)?.name ?? t('wholeFarm')}, ${cropName(plan)}`;
  };

  return (
    <div className="space-y-4">
      <LivingFarm farm={farm} plans={plans} cheer={cheer} onFinish={finish} />
      <DangerCards dangers={dangersOf(farm, plans)} />
      {warning}
      {given}

      <section className="space-y-3">
        <h1 className="text-2xl font-extrabold">{t('todayTasks')}</h1>
        <AnimatePresence initial={false}>
          {today.map((task) => (
            <motion.div key={task.id} layout exit={{ opacity: 0, x: 80 }} transition={{ duration: 0.3 }}>
              <JobCard task={task} where={where(task)} onChanged={onReload} onDone={onDone} />
            </motion.div>
          ))}
        </AnimatePresence>
        {today.length === 0 && (
          <div className="farm-card flex items-center gap-3 p-4 text-lg font-bold">
            <CheckCircle2 className="h-9 w-9 text-farm-primary" /> {t('noWork')}
          </div>
        )}
        {next && (
          <div className="farm-card px-4 py-2">
            <div className="pt-1 text-sm font-semibold text-farm-muted">{t('nextWork')}</div>
            <JobRow key={next.id} task={next} onChanged={onReload} />
          </div>
        )}
      </section>

      {readyToCut.length > 0 && (
        <section className="space-y-3 rounded-2xl border-2 border-farm-primary bg-green-50 p-4">
          <h2 className="text-lg font-extrabold">{t('harvestReady')}: {readyToCut.map(cropName).join(', ')}</h2>
          <Link to="/harvest" className="farm-btn-primary w-full"><Store className="h-6 w-6" /> {t('seePrices')}</Link>
          <Link to="/crops" className="farm-btn-secondary w-full">{t('newSeason')}</Link>
        </section>
      )}

      {finished.length > 0 && (
        <section className="space-y-3 rounded-2xl border-2 border-farm-primary bg-green-50 p-4">
          <h2 className="text-lg font-extrabold">{finished.map(cropName).join(', ')}: {t('seasonDone')}</h2>
          <Link to="/crops" className="farm-btn-primary w-full">{t('newSeason')}</Link>
        </section>
      )}

      <WeatherCard env={farm.env_snapshot} />
    </div>
  );
}
