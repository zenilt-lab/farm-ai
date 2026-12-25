import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck2, ChevronDown, Share2, Sprout } from 'lucide-react';
import { getAssetUrl, shareLink } from '../api';
import { JobRow } from '../components/Jobs';
import { NeedFarm } from '../components/NeedFarm';
import { SeasonSlider } from '../components/SeasonSlider';
import { SeasonSteps } from '../components/SeasonSteps';
import { Choices, EmptyState } from '../components/ui';
import { CROP_NAMES } from '../crops';
import { harvestDate } from '../growth';
import { indianNumber, useI18n } from '../i18n';
import type { Farm, SeasonPlan } from '../types';

export function SeasonPlanPage({
  farm,
  plans,
  warning,
  onReload,
}: {
  farm: Farm | null;
  plans: SeasonPlan[];
  warning: React.ReactNode;
  onReload: () => Promise<void>;
}) {
  const { lang, t, formatArea, day } = useI18n();
  const [planId, setPlanId] = useState(plans[0]?.id);
  const [msg, setMsg] = useState('');

  if (!farm) return <NeedFarm />;
  const plan = plans.find((p) => p.id === planId) ?? plans[0];
  if (!plan) {
    return (
      <EmptyState
        icon={<CalendarCheck2 className="h-7 w-7" />}
        title={t('noPlan')}
        body={t('noPlanBody')}
        action={<Link to="/crops" className="farm-btn-primary">{t('pickCrop')}</Link>}
      />
    );
  }

  const cropName = (p: SeasonPlan) => CROP_NAMES[p.crop_id]?.[lang] ?? p.crop_name;
  const land = (p: SeasonPlan) => farm.plots.find((x) => x.id === p.plot_id)?.name ?? t('wholeFarm');
  const waiting = plan.tasks.filter((x) => x.status === 'pending');
  const done = plan.tasks.filter((x) => x.status === 'done');
  const jobs = plan.tasks.filter((x) => x.status !== 'skipped'); // skipped: before this plan began
  const { seed_kg, fym_kg, npk } = plan.quantities_summary;
  const toBuy = [
    [t('seed'), `${indianNumber(seed_kg, 1)} ${t('kg')}`],
    [t('compost'), `${indianNumber(fym_kg)} ${t('kg')}`],
    [t('urea'), `${indianNumber(npk.bags.urea_45kg, 1)} ${t('bags')} (45 ${t('kg')})`],
    [t('dap'), `${indianNumber(npk.bags.dap_50kg, 1)} ${t('bags')} (50 ${t('kg')})`],
    [t('mop'), `${indianNumber(npk.bags.mop_50kg, 1)} ${t('bags')} (50 ${t('kg')})`],
  ];

  const share = async () => {
    try {
      const sent = await shareLink(`FARM AI: ${cropName(plan)}`, t('todayTasks'), getAssetUrl(`/share/${plan.share_token}?lang=${lang}`));
      setMsg(t(sent ? 'shareOpened' : 'linkCopied'));
    } catch {
      setMsg(''); // the farmer closed the share menu
    }
  };

  const drawer = 'flex items-center justify-between text-base font-bold';

  return (
    <div className="space-y-4">
      {plans.length > 1 && (
        <Choices value={plan.id} onChange={setPlanId} options={plans.map((p) => ({ value: p.id, label: `${land(p)}: ${cropName(p)}` }))} />
      )}

      <section className="farm-card space-y-2 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h1 className="text-2xl font-extrabold">{cropName(plan)}</h1>
          <span className="text-base text-farm-muted">{land(plan)}, {formatArea(plan.area_ha)}</span>
        </div>
        <SeasonSlider key={plan.id} farm={farm} plan={plan} />
        <div className="py-2"><SeasonSteps key={plan.id} plan={plan} onChanged={onReload} /></div>
        <div className="flex flex-wrap justify-between gap-x-3 text-base">
          <span>{t('jobsDone', { n: done.length, total: jobs.length })}</span>
          <span>{t('harvestOn', { date: day(harvestDate(plan)) })}</span>
        </div>
      </section>

      {warning}

      {waiting.length > 0 && (
        <section className="farm-card p-4">
          <h2 className="text-lg font-bold">{t('comingWork')}</h2>
          {waiting.slice(0, 3).map((task) => <JobRow key={task.id} task={task} onChanged={onReload} />)}
        </section>
      )}

      <button type="button" onClick={() => void share()} className="farm-btn-secondary w-full">
        <Share2 className="h-5 w-5" /> {t('shareFamily')}
      </button>
      {msg && <p role="status" className="text-center text-base">{msg}</p>}

      <details className="farm-card group p-4">
        <summary className={drawer}>{t('thingsToBuy')} <ChevronDown className="h-5 w-5 transition group-open:rotate-180" /></summary>
        <dl className="mt-2 divide-y divide-farm-border">
          {toBuy.map(([name, amount]) => (
            <div key={name} className="flex justify-between py-2 text-base">
              <dt>{name}</dt>
              <dd className="font-bold">{amount}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-sm text-farm-muted">{t(plan.soil_test_id ? 'withSoilCard' : 'noSoilCard')}</p>
        <p className="text-sm text-farm-muted">{t('source')}: {plan.rule_source}</p>
      </details>

      <details className="farm-card group p-4">
        <summary className={drawer}>{t('allWork')} <ChevronDown className="h-5 w-5 transition group-open:rotate-180" /></summary>
        <div className="mt-2">
          {jobs.map((task) => <JobRow key={task.id} task={task} onChanged={onReload} />)}
        </div>
      </details>

      <Link to="/crops" className="farm-btn-secondary w-full"><Sprout className="h-5 w-5" /> {t('otherCrop')}</Link>
    </div>
  );
}
