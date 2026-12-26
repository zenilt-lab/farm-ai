import React, { useEffect, useState } from 'react';
import { MapPin, Store, Truck, Warehouse } from 'lucide-react';
import { api } from '../api';
import { CropCosts, TransportForm } from '../components/Costs';
import { CropPicker } from '../components/CropPicker';
import { NeedFarm } from '../components/NeedFarm';
import { PriceByMonth } from '../components/PriceByMonth';
import { Choices, CountUp, PageTitle } from '../components/ui';
import { useI18n } from '../i18n';
import type { Farm, HarvestEstimate, MarketView, SeasonPlan, WeightUnit } from '../types';

const FAR_KM = 200;
const UNITS: WeightUnit[] = ['kg', 'qtl', 'ton'];

export function HarvestPage({ farm, plans }: { farm: Farm | null; plans: SeasonPlan[] }) {
  const { t, formatArea, money, price, weight, day, month, weightUnit, setWeightUnit } = useI18n();
  const [cropId, setCropId] = useState(plans[0]?.crop_id ?? 'wheat');
  const [view, setView] = useState<MarketView | HarvestEstimate | null>(null);
  const [failed, setFailed] = useState(false);
  const [changed, setChanged] = useState(0);
  const [asking, setAsking] = useState<number | null>(null); // the market whose transport cost is being changed

  // Use the land the crop really grows on; the whole farm if it is not planted yet
  const planted = plans.filter((p) => p.crop_id === cropId).reduce((sum, p) => sum + p.area_ha, 0);
  const area = planted || farm?.area_ha || 0;

  useEffect(() => {
    if (!farm) return;
    let current = true;
    api
      .get<MarketView | HarvestEstimate>(`/farms/${farm.id}/harvest-estimate?crop_id=${cropId}${area ? `&area_ha=${area}` : ''}`)
      .then((res) => {
        if (!current) return;
        setView(res);
        setFailed(false);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [farm?.id, cropId, area, changed]);

  if (!farm) return <NeedFarm />;
  const est = view && 'income_range_inr' in view ? view : null; // null for a crop with prices only
  const income = est?.income_range_inr;
  const then = est?.harvest_price;
  const best = view?.local_mandis[0];
  const far = view?.far_mandi;
  const live = best?.is_sample === false;
  const known = !!view?.transport_known;
  const after = t(known ? 'afterTransport' : 'beforeTransport');
  const saved = () => {
    setAsking(null);
    setChanged((n) => n + 1);
  };
  const dearer = view?.local_mandis.find((m) => best && m.net_price_inr_per_qtl > best.net_price_inr_per_qtl);

  return (
    <div className="space-y-4">
      <PageTitle title={t('sellTitle')} subtitle={formatArea(area)} />
      <CropPicker value={cropId} onChange={setCropId} own={plans.map((p) => p.crop_id)} />
      {failed && <p className="rounded-xl bg-amber-100 p-4 text-base">{t('tryAgain')}</p>}

      {view && (
        <>
          <section className="space-y-3">
            <h2 className="text-xl font-extrabold">{t('whereToSell')}</h2>
            {!best && <p className="rounded-xl bg-amber-100 p-4 text-base text-amber-900">{t('noMarkets')}</p>}
            {best && !known && <TransportForm key={best.mandi_name} farmId={farm.id} market={best} onSaved={saved} />}
            {best && (
              <div className="rounded-2xl border-2 border-farm-primary bg-white p-4">
                <div className="text-base">{t('sellHere')}</div>
                <div className="text-2xl font-extrabold text-farm-primary">{best.mandi_name}</div>
                <div className="text-base">{t(known ? 'youGet' : 'marketPrice')} <b>{price(best.net_price_inr_per_qtl)}</b> {after}</div>
                {dearer && <div className="mt-1 text-base font-semibold text-farm-primary">{t('closerIsBetter', { name: dearer.mandi_name })}</div>}
                <div aria-hidden className="mt-3 flex items-center gap-2">
                  <Warehouse className="h-7 w-7 shrink-0 text-farm-accent" />
                  <div className="relative h-8 flex-1 border-b-4 border-dotted border-slate-300">
                    <Truck key={best.id} className="truck absolute bottom-0 h-7 w-7 text-farm-primary" />
                  </div>
                  <Store className="h-7 w-7 shrink-0 text-farm-primary" />
                  <span className="text-base font-bold">~{best.distance_km} {t('km')}</span>
                </div>
              </div>
            )}
            {far && (
              <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4">
                <div className="text-base font-bold text-amber-900">{t('farPaysMore')}</div>
                <div className="text-xl font-extrabold">{far.mandi_name}</div>
                <div className="text-base text-farm-muted">{far.district}, ~{far.distance_km} {t('km')}, {day(far.price_date)}</div>
                <div className="mt-1 text-base">
                  {t(known ? 'youGet' : 'marketPrice')} <b>{price(far.net_price_inr_per_qtl)}</b> {after}
                </div>
                {known && est && <div className="text-base">{t('moreForHarvest', { money: money(Math.round((far.gain_inr_per_qtl * est.yield_qtl_range.expected) / 100) * 100) })}</div>}
                <div className="mt-2 text-base font-semibold text-amber-900">{t('callFirst')}</div>
              </div>
            )}
            <div>
              <div className="mb-1 text-sm font-semibold text-farm-muted">{t('priceIn')}</div>
              <Choices value={weightUnit} onChange={setWeightUnit} options={UNITS.map((u) => ({ value: u, label: t(u) }))} />
            </div>
            {best && <h3 className="text-lg font-bold">{t('nearMarkets')}</h3>}
            {view.local_mandis.map((m, i) => (
              <div key={m.id} className={`farm-card p-4 ${i === 0 ? 'border-2 border-farm-primary' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-lg font-bold">{i === 0 && <span className="text-farm-primary">★ </span>}{m.mandi_name}</div>
                    <div className="flex items-center gap-1 text-base text-farm-muted"><MapPin className="h-4 w-4" /> ~{m.distance_km} {t('km')}{live && <>, {day(m.price_date)}</>}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-extrabold">{price(m.net_price_inr_per_qtl)}</div>
                    <div className="text-sm text-farm-muted">{after}</div>
                  </div>
                </div>
                <div className="mt-1 text-sm text-farm-muted">
                  {m.transport_cost_per_qtl !== null && (
                    <>
                      {t('marketPrice')} {price(m.modal_price_inr_per_qtl)}, {t('transport')} {price(m.transport_cost_per_qtl)} ({t(m.own_trip ? 'yourNumber' : 'fromYourTrip')})
                    </>
                  )}
                </div>
                {known && (asking === m.id ? (
                  <div className="mt-2"><TransportForm farmId={farm.id} market={m} onSaved={saved} onCancel={() => setAsking(null)} /></div>
                ) : (
                  <button type="button" onClick={() => setAsking(m.id)} className="min-h-[44px] text-base font-semibold text-farm-primary underline">{t('changeTransport')}</button>
                ))}
              </div>
            ))}
            {best && <div className={`rounded-xl px-4 py-3 text-base ${live ? 'bg-green-100 text-farm-primary-dark' : 'bg-amber-100 text-amber-900'}`}>
              <b>{t(live ? 'livePrice' : 'samplePrice')}.</b> {t(live ? 'liveBody' : 'sampleBody')}
              {view.local_mandis.every((m) => m.distance_km > FAR_KM) && <> {t('farAway')}</>}
            </div>}
          </section>

          {view.price_history && <PriceByMonth key={cropId} history={view.price_history} harvestMonth={then?.month} />}
          {!est && <p className="rounded-xl bg-white p-4 text-base">{t('onlyPrices')}</p>}

          {est && income && then && (<>
          <section className="rounded-2xl bg-farm-primary-dark p-5 text-white">
            <div className="text-base">{t('youMayGet')}</div>
            <div className="text-3xl font-extrabold"><CountUp value={income.net_expected} show={money} /></div>
            <div className="mt-1 text-base">{t('badSeason')}: {money(income.net_low)}</div>
            <div className="text-base">{t('goodSeason')}: {money(income.net_high)}</div>
            <div className="mt-3 border-t border-white/25 pt-3 text-base">
              <div>{t('harvestAmount')}: <b>{weight(est.yield_qtl_range.low, false)}–{weight(est.yield_qtl_range.high)}</b></div>
              <div>{t('cost')}: <b>{money(est.cost_estimate_inr)}</b></div>
              <div>{t('priceThen', { month: month(then.month) })}: <b>{price(then.price)}</b></div>
              {then.low !== null && then.high !== null && <div>{t('priceBand', { low: price(then.low), high: price(then.high) })}</div>}
              {then.basis_month && <div>{t('priceLastMonth', { month: `${month(Number(then.basis_month.slice(5)))} ${then.basis_month.slice(0, 4)}` })}</div>}
            </div>
            {!known && <div className="mt-2 text-base font-semibold">{t('transportNotCounted')}</div>}
            <div className="mt-2 text-sm text-green-100">{t('estimateOnly')}</div>
          </section>

          <section className="farm-card p-4">
            <h2 className="mb-2 text-lg font-bold">{t('costParts')}</h2>
            <CropCosts
              key={cropId}
              farmId={farm.id}
              cropId={cropId}
              areaHa={est.area_ha}
              parts={est.cost_breakdown_inr}
              own={est.own_cost_parts}
              harvestQtl={est.yield_qtl_range.expected}
              ownYield={est.own_yield}
              onSaved={saved}
            />
          </section>
          </>)}
        </>
      )}
    </div>
  );
}
