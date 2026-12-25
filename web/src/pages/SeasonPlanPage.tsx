import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarCheck2,
  Camera,
  CheckCircle2,
  CloudRain,
  Flame,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { api, getAssetUrl, shareLink } from '../api';
import { DataBadge, EmptyState, SectionHeader } from '../components/ui';
import { PageReveal, StaggerCard } from '../components/MotionPrimitives';
import { useI18n } from '../i18n';
import { refreshForecast } from '../weather';
import type { PlanTask, SeasonPlan } from '../types';

export function SeasonPlanPage({
  plan,
  onPlanReload,
}: {
  plan: SeasonPlan | null;
  onPlanReload: () => Promise<void>;
}) {
  const { lang, formatArea, t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [pivotMsg, setPivotMsg] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'done'>('all');

  if (!plan) {
    return (
      <EmptyState
        icon={<CalendarCheck2 className="h-7 w-7" />}
        title="No Season Plan yet"
        body="Choose one of the Top 3 crops to generate your dated plan using verified ICAR/SAU rules."
        action={
          <Link to="/crops" className="farm-btn-primary">
            Choose a Crop
          </Link>
        }
      />
    );
  }

  const runPivot = async (event_type: 'auto_weather' | 'rain' | 'heat') => {
    setBusy(true);
    setPivotMsg('');
    try {
      if (event_type === 'auto_weather') {
        // If this fails, the server refuses to move tasks on an old or sample forecast and says why
        await refreshForecast(plan.farm_id).catch(() => undefined);
      }
      const res = await api.post<any>(`/plans/${plan.id}/pivot`, {
        event_type,
        rain_mm: 24,
        max_temp_c: 40,
        shift_days: 2,
      });
      await onPlanReload();
      setPivotMsg(res.alert_title || res.message || `Updated ${res.moved_count} task(s).`);
    } catch (e: any) {
      setPivotMsg(e?.message || 'Pivot failed.');
    } finally {
      setBusy(false);
    }
  };

  const completeTask = async (task: PlanTask, file?: File) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('completed_by', 'Farmer');
      if (file) fd.append('photo', file);
      await api.post(`/tasks/${task.id}/complete`, fd);
      await onPlanReload();
    } finally {
      setBusy(false);
    }
  };

  const reopenTask = async (taskId: number) => {
    setBusy(true);
    try {
      await api.post(`/tasks/${taskId}/reopen`);
      await onPlanReload();
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    const shareUrl = getAssetUrl(`/share/${plan.share_token}?lang=${lang}`);
    const shared = await shareLink(
      `FARM AI — ${plan.crop_name} Tasks`,
      `View today's farm tasks for ${plan.crop_name} (read-only link):`,
      shareUrl
    );
    setPivotMsg(shared ? 'Share menu opened!' : `Link copied: ${shareUrl}`);
  };

  const tasks = plan.tasks.filter((tk) => (filter === 'all' ? true : tk.status === filter));
  const doneCount = plan.tasks.filter((tk) => tk.status === 'done').length;
  const bags = plan.quantities_summary?.npk?.bags;

  return (
    <PageReveal className="space-y-4">
      <SectionHeader
        title={`${plan.crop_name} Season Plan`}
        subtitle={`${formatArea(plan.area_ha)} · Method: ${plan.farming_method} · Sown ${plan.sowing_date}`}
        badge={<DataBadge kind="verified" label={t('verifiedRule')} />}
      />

      {/* Verified Quantities Summary (NEVER FROM AI) */}
      <div className="farm-card p-4 space-y-2.5">
        <div className="flex items-center justify-between text-xs font-bold text-farm-primary">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="h-4 w-4" /> Total Verified Input Quantities (No AI Guesswork)
          </span>
          <span>
            {doneCount}/{plan.tasks.length} done
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-green-100">
          <div
            className="h-full rounded-full bg-farm-primary transition-all duration-300"
            style={{ width: `${plan.tasks.length ? (doneCount / plan.tasks.length) * 100 : 0}%` }}
          />
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-farm-bg p-2.5">
            <div className="text-[10px] text-farm-muted">Certified Seed</div>
            <div className="font-bold">{plan.quantities_summary?.seed_kg} kg</div>
          </div>
          <div className="rounded-xl bg-farm-bg p-2.5">
            <div className="text-[10px] text-farm-muted">FYM / Compost</div>
            <div className="font-bold">{plan.quantities_summary?.fym_kg?.toLocaleString()} kg</div>
          </div>
          {bags && (
            <div className="col-span-2 rounded-xl bg-green-50 border border-green-200 p-2.5">
              <div className="text-[10px] font-semibold text-green-800">
                Soil-Adjusted Fertilizer Bags (Total Season)
              </div>
              <div className="mt-0.5 font-bold text-farm-primary-dark">
                Urea: {bags.urea_45kg} bags (45kg) · DAP: {bags.dap_50kg} bags (50kg) · MOP: {bags.mop_50kg} bags
              </div>
              <div className="mt-0.5 text-[10px] text-farm-muted">
                {plan.quantities_summary?.npk?.adjustment_note}
              </div>
            </div>
          )}
        </div>
        <div className="text-[10px] text-farm-muted">Source: {plan.rule_source}</div>
      </div>

      {/* Weather Pivot Controls & Share */}
      <div className="farm-card p-3 space-y-2">
        <div className="text-xs font-bold text-farm-primary-dark">Dynamic Weather Pivot</div>
        <div className="grid grid-cols-3 gap-2">
          <button type="button" disabled={busy} onClick={() => void runPivot('auto_weather')} className="farm-btn-secondary text-[11px] px-2">
            <Sparkles className="h-3.5 w-3.5 text-farm-primary" /> Auto
          </button>
          <button type="button" disabled={busy} onClick={() => void runPivot('rain')} className="farm-btn-secondary text-[11px] px-2">
            <CloudRain className="h-3.5 w-3.5 text-sky-600" /> {t('simulateRain')}
          </button>
          <button type="button" disabled={busy} onClick={() => void runPivot('heat')} className="farm-btn-secondary text-[11px] px-2">
            <Flame className="h-3.5 w-3.5 text-amber-600" /> {t('simulateHeat')}
          </button>
        </div>
        <button type="button" onClick={() => void handleShare()} className="farm-btn-primary w-full text-xs">
          <Share2 className="h-4 w-4" /> {t('shareFamily')}
        </button>
        {pivotMsg && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-medium text-amber-900">
            {pivotMsg}
          </div>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-2">
        {(['all', 'pending', 'done'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold capitalize transition ${
              filter === f ? 'bg-farm-primary text-white' : 'bg-white border border-farm-border text-farm-primary-dark'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {/* Dated Tasks Timeline */}
      <div className="space-y-3">
        {tasks.map((tk, idx) => (
          <StaggerCard
            key={tk.id}
            index={idx}
            className={`farm-card p-4 space-y-2 ${
              tk.status === 'done'
                ? 'opacity-75 bg-green-50/50'
                : tk.priority === 'urgent'
                ? 'border-amber-400 ring-1 ring-amber-300'
                : ''
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                  <span className="rounded-full bg-farm-bg border border-farm-border px-2 py-0.5 text-farm-primary-dark">
                    {tk.due_date}
                  </span>
                  <span className="uppercase text-farm-muted">{tk.category.replace('_', ' ')}</span>
                  {tk.priority === 'urgent' && <DataBadge kind="warning" label="URGENT" />}
                  {tk.is_organic && tk.category === 'spraying' && <DataBadge kind="organic" label="Organic" />}
                </div>
                <h3 className={`mt-1 text-sm font-extrabold ${tk.status === 'done' ? 'line-through text-slate-500' : 'text-farm-primary-dark'}`}>
                  {tk.title_i18n?.[lang] || tk.title}
                </h3>
              </div>
              {tk.status === 'done' && <CheckCircle2 className="h-5 w-5 shrink-0 text-farm-primary" />}
            </div>

            <p className="text-xs text-farm-muted">{tk.description_i18n?.[lang] || tk.description}</p>
            {tk.quantity_text && (
              <div className="rounded-xl bg-farm-bg border border-farm-border px-3 py-2 text-xs font-semibold text-farm-primary-dark">
                {tk.quantity_text}
              </div>
            )}
            {tk.moved_reason && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-medium text-amber-900">
                {t('movedBecause')}: {tk.moved_reason}
              </div>
            )}
            {tk.proof_photo_url && (
              <img
                src={getAssetUrl(tk.proof_photo_url)}
                alt="Task completion proof"
                className="h-32 w-full rounded-xl object-cover border border-farm-border"
              />
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[10px] text-slate-400 truncate">Source: {tk.rule_source}</span>
              {tk.status === 'pending' ? (
                <div className="flex gap-1.5">
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-farm-primary px-3 py-2 text-xs font-bold text-white">
                    <Camera className="h-3.5 w-3.5" /> {t('markDonePhoto')}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => e.target.files?.[0] && void completeTask(tk, e.target.files[0])}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void completeTask(tk)}
                    className="rounded-xl border border-farm-border bg-white px-3 py-2 text-xs font-semibold text-farm-primary-dark"
                  >
                    Done
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void reopenTask(tk.id)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Undo
                </button>
              )}
            </div>
          </StaggerCard>
        ))}
      </div>
    </PageReveal>
  );
}
