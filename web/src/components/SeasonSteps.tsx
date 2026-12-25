import React from 'react';
import { Check } from 'lucide-react';
import { localDay, useI18n } from '../i18n';
import type { SeasonPlan } from '../types';

const STAGES = ['prepare', 'sow', 'grow', 'cut', 'sell'] as const;
const DAY_MS = 86_400_000;
const SOWING_DAYS = 7;
const HARVEST_DAYS = 14;
const USUAL_DAYS = 120; // plans saved before the crop's length was stored

export const harvestDate = (plan: SeasonPlan) =>
  new Date(Date.parse(plan.sowing_date) + (plan.quantities_summary.duration_days ?? USUAL_DAYS) * DAY_MS).toISOString().slice(0, 10);

export function stageOf(plan: SeasonPlan): (typeof STAGES)[number] {
  const today = Date.parse(localDay());
  const day = Math.round((today - Date.parse(plan.sowing_date)) / DAY_MS);
  const left = Math.round((Date.parse(harvestDate(plan)) - today) / DAY_MS);
  if (left < -HARVEST_DAYS) return 'sell';
  if (left <= 0) return 'cut';
  return day < 0 ? 'prepare' : day <= SOWING_DAYS ? 'sow' : 'grow';
}

/** Where this crop is between preparing the land and selling */
export function SeasonSteps({ plan }: { plan: SeasonPlan }) {
  const { t } = useI18n();
  const now = STAGES.indexOf(stageOf(plan));
  return (
    <ol className="grid grid-cols-5">
      {STAGES.map((stage, i) => (
        <li key={stage} aria-current={i === now ? 'step' : undefined} className="relative text-center">
          {i > 0 && <span className={`absolute right-1/2 top-4 h-1 w-full ${i <= now ? 'bg-farm-primary' : 'bg-green-200'}`} />}
          <span
            className={`relative z-[1] mx-auto flex h-9 w-9 items-center justify-center rounded-full text-base font-bold ${
              i < now ? 'bg-farm-primary text-white' : i === now ? 'bg-farm-primary text-white ring-4 ring-green-200' : 'bg-green-200 text-farm-primary-dark'
            }`}
          >
            {i < now ? <Check className="h-5 w-5" /> : i + 1}
          </span>
          <span className={`mt-1 block text-sm ${i === now ? 'font-extrabold' : 'text-farm-muted'}`}>{t(stage)}</span>
        </li>
      ))}
    </ol>
  );
}
