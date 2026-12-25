import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Droplets, ShieldAlert, Sprout, TrendingUp } from 'lucide-react';
import { api } from '../api';
import { DataBadge, EmptyState, SectionHeader } from '../components/ui';
import { PageReveal, StaggerCard } from '../components/MotionPrimitives';
import { useI18n } from '../i18n';
import type { CropRec, Farm, SeasonPlan } from '../types';

export function CropChoicePage({
  farm,
  onPlanCreated,
}: {
  farm: Farm | null;
  onPlanCreated: (plan: SeasonPlan) => void;
}) {
  const { lang, formatArea, t } = useI18n();
  const navigate = useNavigate();
  const [recs, setRecs] = useState<CropRec[]>([]);
  const [method, setMethod] = useState('drip');
  const [sowingDate, setSowingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [soilUsed, setSoilUsed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!farm) return;
    api
      .get<{ top_3: CropRec[]; all_options: CropRec[]; soil_test_used: boolean }>(
        `/crops/recommendations?farm_id=${farm.id}&farming_method=${method}&language=${lang}`
      )
      .then((res) => {
        setRecs(res.all_options);
        setSoilUsed(res.soil_test_used);
      })
      .catch(() => {});
  }, [farm?.id, method, lang]);

  if (!farm) {
    return (
      <EmptyState
        icon={<Sprout className="h-7 w-7" />}
        title="Map your farm first"
        body="Add your field boundary so we can match crop water needs and profits to your exact area."
      />
    );
  }

  const pickCrop = async (cropId: string) => {
    setBusyId(cropId);
    try {
      const plan = await api.post<SeasonPlan>(`/farms/${farm.id}/plans`, {
        crop_id: cropId,
        sowing_date: sowingDate,
        farming_method: method,
      });
      onPlanCreated(plan);
      navigate('/plan');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <PageReveal className="space-y-4">
      <SectionHeader
        title="Best Crop Choices"
        subtitle={`For ${formatArea(farm.area_ha)} · ${soilUsed ? 'Using your Soil Health Card' : 'Regional soil default'}`}
        badge={<DataBadge kind="estimate" label={t('estimateOnly')} />}
      />

      <div className="farm-card grid grid-cols-2 gap-2.5 p-3">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-farm-muted">Farming Method</label>
          <select value={method} onChange={(e) => setMethod(e.target.value)} className="farm-input text-xs">
            <option value="drip">Drip Irrigation (-35% water)</option>
            <option value="organic">Organic Farming</option>
            <option value="natural">Natural Farming</option>
            <option value="flood">Flood / Furrow</option>
            <option value="polyhouse">Polyhouse</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-farm-muted">Planned Sowing Date</label>
          <input type="date" value={sowingDate} onChange={(e) => setSowingDate(e.target.value)} className="farm-input text-xs" />
        </div>
      </div>

      <div className="space-y-3">
        {recs.map((c, idx) => (
          <StaggerCard key={c.crop_id} index={idx} className="farm-card p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-farm-primary text-xs font-bold text-white">
                    #{idx + 1}
                  </span>
                  <h3 className="text-lg font-extrabold text-farm-primary-dark">
                    {c.name[lang] || c.name.en}
                  </h3>
                  {idx < 3 && <DataBadge kind="verified" label="Top 3" />}
                </div>
                <p className="text-[11px] text-farm-muted mt-0.5">
                  {c.season} · {c.duration_days} days · Match score {c.score}/100
                </p>
              </div>
              <DataBadge
                kind={c.risk_level === 'Low' ? 'live' : c.risk_level === 'Medium' ? 'estimate' : 'warning'}
                label={`${t('risk')}: ${c.risk_level}`}
              />
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2">
                <div className="flex items-center justify-center gap-1 text-[10px] font-semibold text-emerald-800">
                  <TrendingUp className="h-3 w-3" /> {t('expectedProfit')}
                </div>
                <div className="mt-0.5 text-xs font-extrabold text-emerald-900">
                  ₹{Math.round(c.profit_range_inr.expected / 1000)}k
                </div>
                <div className="text-[10px] text-emerald-700">
                  ₹{Math.round(c.profit_range_inr.low / 1000)}k–{Math.round(c.profit_range_inr.high / 1000)}k
                </div>
              </div>
              <div className="rounded-xl bg-sky-50 border border-sky-200 p-2">
                <div className="flex items-center justify-center gap-1 text-[10px] font-semibold text-sky-800">
                  <Droplets className="h-3 w-3" /> {t('waterNeeded')}
                </div>
                <div className="mt-0.5 text-xs font-extrabold text-sky-900">{c.water_needed_mm} mm</div>
                <div className="text-[10px] text-sky-700">{c.irrigation_count} irrigations</div>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-2">
                <div className="flex items-center justify-center gap-1 text-[10px] font-semibold text-amber-800">
                  <ShieldAlert className="h-3 w-3" /> Est. Cost
                </div>
                <div className="mt-0.5 text-xs font-extrabold text-amber-900">
                  ₹{Math.round(c.cost_estimate_inr / 1000)}k
                </div>
                <div className="text-[10px] text-amber-700">Total input</div>
              </div>
            </div>

            <div className="rounded-xl bg-farm-bg border border-farm-border p-3 text-xs leading-relaxed text-farm-primary-dark">
              <span className="font-bold">{t('whyThisCrop')} </span>
              {c.simple_explanation}
              <div className="mt-1 text-[10px] text-farm-muted">Rule Source: {c.rule_source}</div>
            </div>

            <button
              type="button"
              onClick={() => void pickCrop(c.crop_id)}
              disabled={busyId === c.crop_id}
              className={idx === 0 ? 'farm-btn-primary w-full text-sm' : 'farm-btn-secondary w-full text-sm'}
            >
              {busyId === c.crop_id ? 'Creating dated plan...' : `${t('chooseCrop')}: ${c.name[lang] || c.name.en}`}
            </button>
          </StaggerCard>
        ))}
      </div>
    </PageReveal>
  );
}
