import React, { useEffect, useState } from 'react';
import { Activity, MapPin, Sprout, TrendingUp } from 'lucide-react';
import { api } from '../api';
import { DataBadge, EmptyState, SectionHeader } from '../components/ui';
import { PageReveal } from '../components/MotionPrimitives';
import { useI18n } from '../i18n';
import type { Farm, HarvestEstimate, SeasonPlan } from '../types';

export function HarvestPage({
  farm,
  activePlan,
}: {
  farm: Farm | null;
  activePlan: SeasonPlan | null;
}) {
  const { lang, formatArea, t } = useI18n();
  const [cropId, setCropId] = useState(activePlan?.crop_id || 'wheat');
  const [est, setEst] = useState<HarvestEstimate | null>(null);
  const [health, setHealth] = useState<any>(null);

  useEffect(() => {
    if (!farm) return;
    api
      .get<HarvestEstimate>(`/farms/${farm.id}/harvest-estimate?crop_id=${cropId}`)
      .then(setEst)
      .catch(() => {});
    api
      .get(`/farms/${farm.id}/plot-health`)
      .then(setHealth)
      .catch(() => {});
  }, [farm?.id, cropId]);

  if (!farm) {
    return (
      <EmptyState
        icon={<Sprout className="h-7 w-7" />}
        title="Map your farm first"
        body="We calculate yield & mandi income ranges from your exact farm area."
      />
    );
  }

  return (
    <PageReveal className="space-y-4">
      <SectionHeader
        title="Harvest & Best Mandi"
        subtitle={`Estimates for ${formatArea(farm.area_ha)} — never guaranteed profit`}
        badge={<DataBadge kind="estimate" label={t('estimateOnly')} />}
      />

      <div className="farm-card p-3 flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-farm-primary-dark">Select Crop</span>
        <select value={cropId} onChange={(e) => setCropId(e.target.value)} className="farm-input w-44 text-sm">
          <option value="wheat">Wheat (ઘઉં)</option>
          <option value="groundnut">Groundnut (મગફળી)</option>
          <option value="cotton">Cotton (કપાસ)</option>
          <option value="tomato">Tomato (ટામેટા)</option>
        </select>
      </div>

      {est && (
        <>
          <div className="rounded-3xl bg-gradient-to-br from-amber-700 to-farm-accent p-5 text-white shadow-soft">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-100">
                Est. Net Income ({est.crop_name[lang] || est.crop_name.en})
              </span>
              <TrendingUp className="h-5 w-5 text-amber-200" />
            </div>
            <div className="mt-1 text-3xl font-extrabold">
              ₹{est.income_range_inr.net_expected.toLocaleString()}
            </div>
            <div className="mt-1 text-xs text-amber-100">
              Range: ₹{est.income_range_inr.net_low.toLocaleString()} – ₹{est.income_range_inr.net_high.toLocaleString()}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-2xl bg-white/15 p-2.5">
                <div className="text-[10px] text-amber-100">Est. Yield</div>
                <div className="font-bold">
                  {est.yield_qtl_range.low}–{est.yield_qtl_range.high} qtl
                </div>
              </div>
              <div className="rounded-2xl bg-white/15 p-2.5">
                <div className="text-[10px] text-amber-100">Est. Input Cost</div>
                <div className="font-bold">₹{est.cost_estimate_inr.toLocaleString()}</div>
              </div>
            </div>
            <div className="mt-2.5 text-[10px] text-amber-100/90">{est.disclaimer}</div>
          </div>

          <div className="farm-card p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Nearby Mandis (Sorted by Net Price)</h3>
              <DataBadge
                kind={est.mandis[0]?.is_sample ? 'simulated' : 'live'}
                label={est.mandis[0]?.is_sample ? 'Sample Prices' : 'LIVE'}
              />
            </div>
            <p className="text-[11px] text-farm-muted">
              Net Price = Modal Price minus approx transport cost per quintal.
            </p>
            <div className="space-y-2">
              {est.mandis.map((m, idx) => (
                <div
                  key={m.id}
                  className={`rounded-2xl border p-3 ${
                    idx === 0 ? 'border-farm-primary bg-green-50/70' : 'border-farm-border bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-bold">
                        <MapPin className="h-3.5 w-3.5 text-farm-primary" />
                        {m.mandi_name}
                        {idx === 0 && <DataBadge kind="live" label="Best Net" />}
                      </div>
                      <div className="text-[11px] text-farm-muted">
                        {m.district} · {m.distance_km} km · Date: {m.price_date}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-extrabold text-farm-primary-dark">
                        ₹{m.net_price_inr_per_qtl}/qtl
                      </div>
                      <div className="text-[10px] text-farm-muted">
                        Modal ₹{m.modal_price_inr_per_qtl} − ₹{m.transport_cost_per_qtl} trans.
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Plot Health NDVI & Simulated Polyhouse Sensors */}
      {health && (
        <div className="farm-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <Activity className="h-4 w-4 text-farm-primary" /> Plot Health & Polyhouse Preview
            </h3>
            <DataBadge kind="simulated" label={t('simulated')} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {health.plots_ndvi.map((p: any, i: number) => (
              <div key={i} className="rounded-xl bg-farm-bg border border-farm-border p-2.5 text-xs">
                <div className="font-bold truncate">{p.plot_name}</div>
                <div className="mt-0.5 text-farm-primary font-extrabold">NDVI {p.ndvi}</div>
                <div className="text-[10px] text-farm-muted">{p.status} · {p.farming_method}</div>
              </div>
            ))}
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <div className="text-[11px] font-semibold text-slate-700 mb-2">
              Latest Simulated Polyhouse Sensor Trend (12h)
            </div>
            <div className="flex items-end gap-1 h-16">
              {health.polyhouse_readings.map((r: any, i: number) => (
                <div
                  key={i}
                  title={`${r.time}: ${r.soil_moisture_pct}% moisture, ${r.temp_c}°C`}
                  className="flex-1 rounded-t bg-farm-secondary/80 transition-all"
                  style={{ height: `${Math.max(20, Math.min(100, r.soil_moisture_pct))}%` }}
                />
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-slate-400">
              <span>{health.polyhouse_readings[0]?.time}</span>
              <span>Soil Moisture % (Simulated)</span>
              <span>{health.polyhouse_readings[health.polyhouse_readings.length - 1]?.time}</span>
            </div>
          </div>
        </div>
      )}
    </PageReveal>
  );
}
