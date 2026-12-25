import React from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Store } from 'lucide-react';
import { comingJobs, dueJobs, JobCard, JobRow } from '../components/Jobs';
import { stageOf } from '../components/SeasonSteps';
import { DangerCards, WeatherCard } from '../components/Weather';
import { CROP_NAMES } from '../crops';
import { useI18n } from '../i18n';
import type { Farm, PlanTask, SeasonPlan } from '../types';
import { dangersOf } from '../weather';

/** What to do today, on one farm */
export function HomePage({
  farm,
  plans,
  warning,
  onReload,
}: {
  farm: Farm;
  plans: SeasonPlan[];
  warning: React.ReactNode;
  onReload: () => Promise<void>;
}) {
  const { t, lang } = useI18n();
  const byDate = (a: PlanTask, b: PlanTask) => a.due_date.localeCompare(b.due_date);
  const tasks = plans.flatMap((p) => p.tasks).sort(byDate);
  const today = dueJobs(tasks);
  const next = comingJobs(tasks)[0];
  const readyToCut = plans.filter((p) => ['cut', 'sell'].includes(stageOf(p)));

  const cropName = (p: SeasonPlan) => CROP_NAMES[p.crop_id]?.[lang] ?? p.crop_name;
  const where = (task: PlanTask) => {
    const plan = plans.find((p) => p.id === task.plan_id);
    if (!plan || plans.length < 2) return undefined;
    return `${farm.plots.find((x) => x.id === plan.plot_id)?.name ?? t('wholeFarm')}, ${cropName(plan)}`;
  };

  return (
    <div className="space-y-4">
      <DangerCards dangers={dangersOf(farm, plans)} />
      {warning}

      <section className="space-y-3">
        <h1 className="text-2xl font-extrabold">{t('todayTasks')}</h1>
        {today.map((task) => <JobCard key={task.id} task={task} where={where(task)} onChanged={onReload} />)}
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

      <WeatherCard env={farm.env_snapshot} />
    </div>
  );
}
