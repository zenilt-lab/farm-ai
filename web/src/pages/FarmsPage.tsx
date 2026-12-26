import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, MapPin, Plus } from 'lucide-react';
import { dueJobs } from '../components/Jobs';
import { PageTitle } from '../components/ui';
import { useI18n } from '../i18n';
import type { Farm, SeasonPlan } from '../types';

/** The first step: which farm is the work for? */
export function FarmsPage({
  farms,
  plans,
  given,
  onChoose,
}: {
  farms: Farm[];
  plans: Record<number, SeasonPlan[]>;
  /** Jobs from other people's farms */
  given: React.ReactNode;
  onChoose: (id: number) => void;
}) {
  const { t, formatArea } = useI18n();
  const navigate = useNavigate();
  return (
    <div className="space-y-3">
      {given}
      <PageTitle title={t(farms.length ? 'whichFarm' : 'noFarmYet')} />
      {farms.map((f) => {
        const farmPlans = plans[f.id] ?? [];
        const jobs = dueJobs(farmPlans.flatMap((p) => p.tasks)).length;
        const status = !farmPlans.length ? t('setupUnfinished') : jobs ? t('jobsToday', { n: jobs }) : t('noWork');
        return (
          <button key={f.id} type="button" onClick={() => onChoose(f.id)} className="farm-card flex w-full items-center gap-3 p-4 text-left active:scale-[0.98]">
            <MapPin className="h-9 w-9 shrink-0 text-farm-primary" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xl font-extrabold">{f.name}</span>
              <span className="block text-base text-farm-muted">{[f.village, formatArea(f.area_ha)].filter(Boolean).join(', ')}</span>
              <span className={`block text-base font-semibold ${jobs ? 'text-orange-700' : 'text-farm-primary'}`}>{status}</span>
            </span>
            <ChevronRight className="h-6 w-6 shrink-0" />
          </button>
        );
      })}
      <button type="button" onClick={() => navigate('/new')} className={`${farms.length ? 'farm-btn-secondary' : 'farm-btn-primary'} w-full text-lg`}>
        <Plus className="h-6 w-6" /> {t(farms.length ? 'addFarm' : 'mapFarmCta')}
      </button>
    </div>
  );
}
