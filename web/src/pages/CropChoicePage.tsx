import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, Droplets, IndianRupee, PiggyBank, TriangleAlert } from 'lucide-react';
import { api } from '../api';
import { CropCosts } from '../components/Costs';
import { NeedFarm } from '../components/NeedFarm';
import { Badge, Choices, PageTitle } from '../components/ui';
import { cropPicture } from '../crops';
import { localDay, useI18n } from '../i18n';
import type { CropRec, Farm, SeasonPlan } from '../types';

const METHODS = ['drip', 'flood', 'organic', 'natural', 'polyhouse'] as const;
const RISK = {
  Low: { text: 'riskLow', tone: 'good' },
  Medium: { text: 'riskMedium', tone: 'care' },
  High: { text: 'riskHigh', tone: 'bad' },
} as const;
const WHOLE_FARM = 0;
const SHOWN = 3;

export function CropChoicePage({
  farm,
  guided,
  onPlanCreated,
}: {
  farm: Farm | null;
  /** Inside the guided start, which has its own title */
  guided?: boolean;
  onPlanCreated: () => Promise<void>;
}) {
  const { lang, t, formatArea, money, litres, price, day, month } = useI18n();
  const navigate = useNavigate();
  const [plotId, setPlotId] = useState(WHOLE_FARM);
  const [method, setMethod] = useState('drip');
  const [sowingDate, setSowingDate] = useState(localDay());
  const [recs, setRecs] = useState<CropRec[] | null>(null);
  const [busyId, setBusyId] = useState('');
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [costsChanged, setCostsChanged] = useState(0);

  const plot = farm?.plots.find((p) => p.id === plotId);
  const area = plot?.area_ha ?? farm?.area_ha ?? 0;

  useEffect(() => {
    if (!farm || !sowingDate) return;
    let current = true;
    const params = new URLSearchParams({ farm_id: String(farm.id), farming_method: method, language: lang, sowing_date: sowingDate });
    if (area > 0) params.set('area_ha', String(area));
    api
      .get<{ all_options: CropRec[] }>(`/crops/recommendations?${params}`)
      .then((res) => {
        if (!current) return;
        setRecs(res.all_options);
        setFailed(false);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [farm?.id, area, method, sowingDate, lang, costsChanged]);

  if (!farm) return <NeedFarm />;

  const pick = async (cropId: string) => {
    setBusyId(cropId);
    setFailed(false);
    try {
      await api.post<SeasonPlan>(`/farms/${farm.id}/plans`, {
        crop_id: cropId,
        sowing_date: sowingDate,
        farming_method: method,
        ...(plot && { plot_id: plot.id }),
      });
      await onPlanCreated();
      navigate(guided ? '/' : '/plan');
    } catch {
      setFailed(true);
      setBusyId('');
    }
  };

  // A crop at the wrong time shows a nice profit it will not make, so it waits behind a tap
  const wrongTime = (c: CropRec) => c.fit_notes.some((n) => n.code === 'season_bad');
  const inTime = recs?.filter((c) => !wrongTime(c)) ?? [];
  const late = recs?.filter(wrongTime) ?? [];

  const shown = all ? inTime : inTime.slice(0, SHOWN);
  const sowMonths = (c: CropRec) => c.sowing_months.map((m) => month(m, 'short')).join(', ');

  const card = (c: CropRec, i: number) => {
    const risk = RISK[c.risk_level];
    const profit = c.profit_range_inr;
    const seasons = [
      ['badSeason', profit.low],
      ['normalSeason', profit.expected],
      ['goodSeason', profit.high],
    ] as const;
    return (
      <article key={c.crop_id} className="farm-card space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            {i === 0 && c.risk_level !== 'High' && <div className="text-sm font-bold text-farm-primary">★ {t('bestForYou')}</div>}
            <h2 className="text-xl font-extrabold"><span aria-hidden>{cropPicture(c.crop_id)}</span> {c.name[lang]}</h2>
            <div className="text-base text-farm-muted">{t('sowOnDate', { date: day(c.sowing_date) })}, {t('days', { n: c.duration_days })}</div>
          </div>
          <Badge tone={risk.tone}>{t(risk.text)}</Badge>
        </div>

        <dl className="space-y-1.5 text-base">
          <div className="flex items-center gap-2">
            <IndianRupee className="h-5 w-5 text-amber-700" />
            <dt className="flex-1">{t('youSpend')}</dt>
            <dd className="text-lg font-extrabold">{money(c.cost_estimate_inr)}</dd>
          </div>
          <div className="flex items-center gap-2">
            <PiggyBank className="h-5 w-5 text-farm-primary" />
            <dt className="flex-1">{t('youEarn')}</dt>
            <dd className="text-lg font-extrabold text-farm-primary">{money(profit.expected)}</dd>
          </div>
          <div className="flex items-center gap-2">
            <Droplets className="h-5 w-5 text-sky-600" />
            <dt className="flex-1">{t('waterNeeded')}</dt>
            <dd className="text-right text-base font-bold">{litres(c.water_liters_total_estimate)}</dd>
          </div>
        </dl>

        <ul className="space-y-1 text-base">
          {c.fit_notes.filter((n) => n.code !== 'heat').map((n) => (
            <li key={n.code} className="flex items-center gap-2">
              {n.good ? <Check className="h-5 w-5 shrink-0 text-farm-primary" /> : <TriangleAlert className="h-5 w-5 shrink-0 text-red-600" />}
              {t(n.code)}
            </li>
          ))}
        </ul>

        <details className="group rounded-2xl bg-farm-bg p-3">
          <summary className="flex items-center justify-between text-base font-bold">
            {t('seeMore')} <ChevronDown className="h-5 w-5 transition group-open:rotate-180" />
          </summary>
          <div className="mt-2 space-y-3 text-base">
            <div>
              <h3 className="font-bold">{t('profitBySeason')}</h3>
              {seasons.map(([name, amount]) => (
                <div key={name} className="flex justify-between py-0.5">
                  <span>{t(name)}</span>
                  <b className={amount < 0 ? 'text-red-700' : ''}>{money(amount)}{amount < 0 && ` (${t('loss')})`}</b>
                </div>
              ))}
            </div>
            <div>
              <h3 className="font-bold">{t('priceThen', { month: month(c.harvest_price.month) })}</h3>
              <p>{price(c.harvest_price.price)}</p>
              {c.harvest_price.low !== null && c.harvest_price.high !== null && <p>{t('priceBand', { low: price(c.harvest_price.low), high: price(c.harvest_price.high) })}</p>}
            </div>
            <div>
              <h3 className="font-bold">{t('costParts')}</h3>
              <CropCosts
                farmId={farm.id}
                cropId={c.crop_id}
                areaHa={area || 1}
                parts={c.cost_breakdown_inr}
                own={c.own_cost_parts}
                harvestQtl={c.yield_qtl_range.expected}
                ownYield={c.own_yield}
                onSaved={() => setCostsChanged((n) => n + 1)}
              />
            </div>
            <div>
              <h3 className="font-bold">{t('risk')}</h3>
              {c.fit_notes.filter((n) => !n.good).map((n) => <p key={n.code}>• {t(n.code, { n: n.temp_c ?? '' })}</p>)}
            </div>
            <p>
              <b>{t('waterNeeded')}:</b> {t('perWatering', { amount: litres(c.water_liters_per_watering), n: c.irrigation_count })}
            </p>
            <p className="text-sm text-farm-muted">{t('estimateOnly')}. {t('source')}: {c.rule_source}</p>
          </div>
        </details>

        <button
          type="button"
          onClick={() => void pick(c.crop_id)}
          disabled={!!busyId}
          className={`${i === 0 ? 'farm-btn-primary' : 'farm-btn-secondary'} w-full`}
        >
          {t(busyId === c.crop_id ? 'making' : 'growThis')}
        </button>
      </article>
    );
  };

  return (
    <div className="space-y-4">
      {!guided && <PageTitle title={t('pickCrop')} subtitle={formatArea(area)} />}

      <section className="farm-card space-y-3 p-4">
        {farm.plots.length > 0 && (
          <div>
            <div className="mb-1 text-sm font-semibold text-farm-muted">{t('whichLand')}</div>
            <Choices
              value={plotId}
              onChange={(id) => {
                setPlotId(id);
                const chosen = farm.plots.find((p) => p.id === id)?.farming_method;
                if (chosen && (METHODS as readonly string[]).includes(chosen)) setMethod(chosen);
              }}
              options={[{ value: WHOLE_FARM, label: t('wholeFarm') }, ...farm.plots.map((p) => ({ value: p.id, label: p.name }))]}
            />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="mb-1 block text-sm font-semibold text-farm-muted">{t('sowOn')}</span>
            <input type="date" value={sowingDate} onChange={(e) => setSowingDate(e.target.value)} className="farm-input" />
          </label>
          <label>
            <span className="mb-1 block text-sm font-semibold text-farm-muted">{t('method')}</span>
            <select value={method} onChange={(e) => setMethod(e.target.value)} className="farm-input">
              {METHODS.map((m) => <option key={m} value={m}>{t(m)}</option>)}
            </select>
          </label>
        </div>
      </section>

      {failed && <p className="rounded-xl bg-amber-100 p-4 text-base">{t('tryAgain')}</p>}
      {!recs && !failed && <div className="farm-card h-60 animate-pulse" />}

      {shown.map(card)}
      {inTime.length > shown.length && (
        <button type="button" onClick={() => setAll(true)} className="farm-btn-secondary w-full">{t('moreCrops', { n: inTime.length - shown.length })}</button>
      )}
      {late.length > 0 && (
        <details className="group space-y-2" open={!inTime.length}>
          <summary className="farm-card flex min-h-[56px] items-center justify-between p-4 text-base font-bold">
            {t('notNow', { n: late.length })} <ChevronDown className="h-5 w-5 transition group-open:rotate-180" />
          </summary>
          {late.map((c, i) => (
            <details key={c.crop_id} className="space-y-2">
              <summary className="farm-card flex min-h-[56px] items-center gap-3 px-4 py-2">
                <span aria-hidden className="text-2xl">{cropPicture(c.crop_id)}</span>
                <span>
                  <b className="block text-base">{c.name[lang]}</b>
                  <span className="text-sm text-farm-muted">{t('sowIn', { months: sowMonths(c) })}</span>
                </span>
              </summary>
              {card(c, inTime.length + i)}
            </details>
          ))}
        </details>
      )}
    </div>
  );
}
