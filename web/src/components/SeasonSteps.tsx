import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, PartyPopper } from 'lucide-react';
import { useI18n } from '../i18n';
import { stageNow, stagesOf, STAGES, type Stage } from '../stages';
import type { SeasonPlan } from '../types';
import { JobRow } from './Jobs';

/** Where this crop is between preparing the land and selling. Tap a step to see and finish its jobs. */
export function SeasonSteps({ plan, onChanged }: { plan: SeasonPlan; onChanged: () => Promise<void> }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<Stage | null>(null);
  const stages = stagesOf(plan);
  const current = stageNow(plan);
  const now = current ? STAGES.indexOf(current) : STAGES.length;
  const shown = stages.find((s) => s.stage === open);

  return (
    <div>
      <ol className="grid grid-cols-5">
        {stages.map(({ stage, jobs, done, complete }, i) => {
          const isNow = i === now;
          const finished = complete && i < now;
          return (
            <li key={stage} aria-current={isNow ? 'step' : undefined} className="relative">
              {i > 0 && (
                <span className="absolute right-1/2 top-5 h-1 w-full bg-green-200">
                  <span className="block h-full bg-farm-primary transition-all duration-700" style={{ width: i <= now ? '100%' : '0%' }} />
                </span>
              )}
              <button
                type="button"
                aria-expanded={open === stage}
                onClick={() => setOpen(open === stage ? null : stage)}
                className="relative z-[1] w-full rounded-xl pb-1 text-center active:scale-95"
              >
                <span
                  key={finished ? 'done' : isNow ? 'now' : 'later'}
                  className={`pop mx-auto flex h-10 w-10 items-center justify-center rounded-full text-base font-bold ${
                    finished
                      ? 'bg-farm-primary text-white'
                      : isNow
                      ? 'bg-farm-primary text-white ring-4 ring-green-200'
                      : i < now
                      ? 'bg-amber-400 text-amber-950' // passed, but a job is still open here
                      : 'bg-green-200 text-farm-primary-dark'
                  }`}
                >
                  {finished ? <Check className="h-6 w-6" /> : i + 1}
                </span>
                <span className={`mt-1 block text-sm leading-tight ${isNow ? 'font-extrabold' : 'text-farm-muted'}`}>{t(stage)}</span>
                {jobs.length > 0 && <span className={`block text-sm tabular-nums ${isNow ? 'font-extrabold text-farm-primary' : 'text-farm-muted'}`}>{done}/{jobs.length}</span>}
              </button>
            </li>
          );
        })}
      </ol>
      {!current && (
        <p role="status" className="mt-2 flex items-center justify-center gap-2 rounded-2xl bg-green-100 p-3 text-lg font-extrabold">
          <PartyPopper className="h-7 w-7 text-amber-600" /> {t('seasonDone')}
        </p>
      )}
      <AnimatePresence initial={false} mode="wait">
        {shown ? (
          <motion.div key={shown.stage} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
            <div className="mt-2 rounded-2xl bg-farm-bg p-3">
              <h3 className="text-base font-extrabold">{t(shown.stage)}</h3>
              {shown.jobs.length ? shown.jobs.map((job) => <JobRow key={job.id} task={job} onChanged={onChanged} />) : <p className="py-2 text-base text-farm-muted">{t('noJobsHere')}</p>}
            </div>
          </motion.div>
        ) : (
          <p className="mt-1 text-center text-sm text-farm-muted">{t('tapStep')}</p>
        )}
      </AnimatePresence>
    </div>
  );
}
