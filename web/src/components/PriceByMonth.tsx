import React, { useState } from 'react';
import { useI18n } from '../i18n';
import type { PriceHistory } from '../types';

const TALLEST = 96;

/** The usual price in each month, so the farmer sees when selling pays best. A tap on a month shows its price. */
export function PriceByMonth({ history, harvestMonth }: { history: PriceHistory; harvestMonth?: number }) {
  const { t, price, month } = useI18n();
  const now = new Date().getMonth() + 1;
  const [chosen, setChosen] = useState(harvestMonth ?? now);
  const top = Math.max(...history.usual);
  const { dear_month: dear, cheap_month: cheap } = history;
  const marks = (m: number) => [m === now && t('nowMark'), m === harvestMonth && t('harvestMark')].filter(Boolean).join(', ');

  return (
    <section className="farm-card p-4">
      <h2 className="text-lg font-bold">{t('priceByMonth')}</h2>
      <p className="text-base">{dear && cheap ? t('dearCheap', { dear: month(dear), cheap: month(cheap) }) : t('sameAllYear')}</p>
      <div aria-live="polite" className="mt-3 rounded-xl bg-farm-bg px-3 py-2">
        <div className="text-sm text-farm-muted">{t('usualIn', { month: month(chosen) })}{marks(chosen) && ` (${marks(chosen)})`}</div>
        <div className="text-xl font-extrabold">{price(history.usual[chosen - 1])}</div>
      </div>
      <div className="mt-3 grid grid-cols-12 items-end">
        {history.usual.map((rupees, i) => {
          const m = i + 1;
          return (
            <button key={m} type="button" aria-pressed={m === chosen} aria-label={`${month(m)}: ${price(rupees)}${marks(m) && `, ${marks(m)}`}`} onClick={() => setChosen(m)} className="flex flex-col items-center">
              <span
                className={`block w-4 rounded-t transition-colors ${m === chosen ? 'bg-farm-primary' : 'bg-green-300'}`}
                style={{ height: Math.max(4, (rupees / top) * TALLEST) }}
              />
              <span className={`w-full border-t border-slate-300 pt-1 text-center text-sm ${m === chosen ? 'font-extrabold' : 'text-farm-muted'}`}>{month(m, 'narrow')}</span>
              <span aria-hidden className={`mt-0.5 h-2 w-2 rounded-full ${m === now ? 'bg-slate-700' : m === harvestMonth ? 'bg-amber-600' : ''}`} />
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex gap-4 text-sm text-farm-muted">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-700" /> {t('nowMark')}</span>
        {harvestMonth && harvestMonth !== now && <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-600" /> {t('harvestMark')}</span>}
      </div>
      <p className="mt-2 text-sm text-farm-muted">{t('sinceYear', { year: history.first_year })}</p>
    </section>
  );
}
