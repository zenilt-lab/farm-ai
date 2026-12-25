import type { PlanTask, SeasonPlan } from './types';

export const STAGES = ['prepare', 'sow', 'grow', 'cut', 'sell'] as const;
export type Stage = (typeof STAGES)[number];

export interface StageState {
  stage: Stage;
  jobs: PlanTask[];
  done: number;
  complete: boolean;
}

function stageOfJob(job: PlanTask, plan: SeasonPlan): Stage {
  switch (job.category) {
    case 'land_preparation':
    case 'seed_quantity':
    case 'nursery':
      return 'prepare';
    case 'sowing':
      return 'sow';
    case 'harvest':
      return 'cut';
    case 'selling':
      return 'sell';
    case 'fertilizer': // the first one goes into the ground before the seed
      return job.original_date <= plan.sowing_date ? 'prepare' : 'grow';
    default:
      return 'grow';
  }
}

/** The five steps of a season with their jobs. A step is complete when its jobs are finished, not when a date has passed. */
export function stagesOf(plan: SeasonPlan): StageState[] {
  const jobs = plan.tasks.filter((x) => x.status !== 'skipped').sort((a, b) => a.due_date.localeCompare(b.due_date));
  return STAGES.map((stage) => {
    const mine = jobs.filter((x) => stageOfJob(x, plan) === stage);
    const done = mine.filter((x) => x.status === 'done').length;
    return { stage, jobs: mine, done, complete: done === mine.length };
  });
}

/**
 * The step the farmer is at: the furthest one with a finished job, or the next one when that is complete.
 * One forgotten job in an early step does not hold the season back. Null when everything is finished.
 */
export function stageNow(plan: SeasonPlan): Stage | null {
  const all = stagesOf(plan);
  const furthest = all.reduce((at, s, i) => (s.done > 0 ? i : at), 0);
  const next = all.find((s, i) => i >= furthest && !s.complete) ?? all.find((s) => !s.complete);
  return next?.stage ?? null;
}

export const isHarvested = (plan: SeasonPlan) => plan.tasks.some((x) => x.category === 'harvest' && x.status === 'done');
