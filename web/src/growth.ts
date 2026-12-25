import { isHarvested } from './stages';
import type { StringKey } from './strings';
import type { SeasonPlan } from './types';

const DAY_MS = 86_400_000;
const USUAL_DAYS = 120; // plans saved before the crop's length was stored
const CLEARED_DAYS = 14; // this long after the harvest date the field is drawn as cut

export type Phase = 'bare' | 'seed' | 'small' | 'leaves' | 'flower' | 'fruit' | 'ripe' | 'over';

/** When flowers, fruit and ripeness usually start, as a part of the crop's whole life */
export const TURNS: Record<string, { flower: number; fruit: number; ripe: number }> = {
  wheat: { flower: 0.53, fruit: 0.66, ripe: 0.87 },
  groundnut: { flower: 0.25, fruit: 0.45, ripe: 0.9 },
  cotton: { flower: 0.38, fruit: 0.5, ripe: 0.74 },
  tomato: { flower: 0.27, fruit: 0.41, ripe: 0.62 },
};

export interface Growth {
  day: number;
  /** 0 at sowing, 1 at harvest */
  part: number;
  phase: Phase;
}

export const planDays = (plan: SeasonPlan) => plan.quantities_summary.duration_days ?? USUAL_DAYS;

/** How the crop usually looks on a date. It is worked out from the sowing date, not measured in the field. */
export function growthOn(plan: SeasonPlan, date: string, sown = true): Growth {
  const day = Math.round((Date.parse(date) - Date.parse(plan.sowing_date)) / DAY_MS);
  const part = Math.min(1, Math.max(0, day / planDays(plan)));
  const turn = TURNS[plan.crop_id] ?? TURNS.wheat;
  const phase: Phase =
    day < 0 || !sown ? 'bare'
    : day > planDays(plan) + CLEARED_DAYS ? 'over'
    : day < 6 ? 'seed'
    : part < 0.15 ? 'small'
    : part < turn.flower ? 'leaves'
    : part < turn.fruit ? 'flower'
    : part < turn.ripe ? 'fruit'
    : 'ripe';
  return { day, part, phase };
}

export const harvestDate = (plan: SeasonPlan) =>
  new Date(Date.parse(plan.sowing_date) + planDays(plan) * DAY_MS).toISOString().slice(0, 10);

/** How the field looks on a day, with what the farmer has marked as done until now */
export function growthNow(plan: SeasonPlan, date: string): Growth {
  const growth = growthOn(plan, date, isSown(plan));
  return isHarvested(plan) ? { ...growth, phase: 'over' } : growth;
}

/** False while the farmer has not marked the sowing job as done */
const isSown = (plan: SeasonPlan) => !plan.tasks.some((x) => x.category === 'sowing' && x.status === 'pending');

const FRUIT: Record<string, StringKey> = { wheat: 'fruitWheat', groundnut: 'fruitGroundnut', cotton: 'fruitCotton', tomato: 'fruitTomato' };

export function phaseText(cropId: string, phase: Phase): StringKey {
  switch (phase) {
    case 'bare': return 'phaseBare';
    case 'seed': return 'phaseSeed';
    case 'small': return 'phaseSmall';
    case 'leaves': return 'phaseLeaves';
    case 'flower': return cropId === 'wheat' ? 'flowerWheat' : 'flowerOther';
    case 'fruit': return FRUIT[cropId] ?? 'phaseLeaves';
    case 'ripe': return 'phaseRipe';
    case 'over': return 'phaseOver';
  }
}

/** One crop for each piece of land: the one standing now, else the last one */
export function cropsToDraw(plans: SeasonPlan[], today: string, most: number): SeasonPlan[] {
  const byLand = new Map<number | null, SeasonPlan>();
  for (const plan of [...plans].sort((a, b) => a.sowing_date.localeCompare(b.sowing_date))) {
    const shown = byLand.get(plan.plot_id);
    if (!shown || growthNow(shown, today).phase === 'over') byLand.set(plan.plot_id, plan);
  }
  return [...byLand.values()].slice(0, most);
}
