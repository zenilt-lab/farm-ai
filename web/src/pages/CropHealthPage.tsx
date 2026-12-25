import React, { useEffect, useState } from 'react';
import { Camera, Leaf, ShieldAlert, Sparkles } from 'lucide-react';
import { api, getAssetUrl } from '../api';
import { DataBadge, EmptyState, SectionHeader } from '../components/ui';
import { PageReveal, StaggerCard } from '../components/MotionPrimitives';
import { useI18n } from '../i18n';
import type { Farm, LeafCheck } from '../types';

const RESULT_BADGE: Record<LeafCheck['data_label'], { kind: 'live' | 'estimate' | 'warning'; label: string }> = {
  LIVE_AI: { kind: 'live', label: 'AI photo check' },
  NOTE_MATCH: { kind: 'estimate', label: 'From your words, not the photo' },
  NOT_IDENTIFIED: { kind: 'warning', label: 'Not identified' },
  SIMULATED: { kind: 'warning', label: 'Old sample, not real' },
};

export function CropHealthPage({
  farm,
  onPlanReload,
}: {
  farm: Farm | null;
  onPlanReload: () => Promise<void>;
}) {
  const { lang, t } = useI18n();
  const [checks, setChecks] = useState<LeafCheck[]>([]);
  const [cropId, setCropId] = useState('tomato');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = async () => {
    if (!farm) return;
    setChecks(await api.get<LeafCheck[]>(`/farms/${farm.id}/leaf-checks`));
  };

  useEffect(() => {
    void load();
  }, [farm?.id]);

  if (!farm) {
    return (
      <EmptyState
        icon={<Leaf className="h-7 w-7" />}
        title="Map your farm first"
        body="Once your farm is saved, snap a leaf photo anytime for organic-first disease advice."
      />
    );
  }

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      const fd = new FormData();
      fd.append('crop_id', cropId);
      fd.append('farmer_note', note);
      fd.append('language', lang);
      if (photo) fd.append('photo', photo);
      const result = await api.post<LeafCheck>(`/farms/${farm.id}/leaf-check`, fd);
      setNote('');
      setPhoto(null);
      setPreview(null);
      await load();
      setMsg(
        result.data_label === 'NOT_IDENTIFIED'
          ? result.symptoms
          : 'Possible match found. Organic solutions are listed first below.'
      );
    } catch (err: any) {
      setMsg(err?.message || 'Scan failed.');
    } finally {
      setBusy(false);
    }
  };

  const addTask = async (checkId: number) => {
    setBusy(true);
    try {
      const res = await api.post<{ title: string }>(`/leaf-checks/${checkId}/add-treatment-task`);
      await onPlanReload();
      setMsg(`Added to today's Season Plan: ${res.title}`);
    } catch (err: any) {
      setMsg(err?.message || 'Create a Season Plan first to add treatment tasks.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageReveal className="space-y-4">
      <SectionHeader
        title="Crop Health — Leaf Doctor"
        subtitle="Photograph a leaf. Organic solutions ALWAYS come first."
        badge={<DataBadge kind="organic" label={t('organicFirst')} />}
      />

      <form onSubmit={handleScan} className="farm-card p-4 space-y-3">
        <div className="grid grid-cols-2 gap-2.5">
          <select value={cropId} onChange={(e) => setCropId(e.target.value)} className="farm-input text-sm">
            <option value="wheat">Wheat (ઘઉં)</option>
            <option value="groundnut">Groundnut (મગફળી)</option>
            <option value="cotton">Cotton (કપાસ)</option>
            <option value="tomato">Tomato (ટામેટા)</option>
          </select>
          <label className="farm-btn-accent cursor-pointer text-xs">
            <Camera className="h-4 w-4" /> Take / Pick Leaf Photo
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setPhoto(f);
                  setPreview(URL.createObjectURL(f));
                }
              }}
            />
          </label>
        </div>

        {preview && (
          <img src={preview} alt="Leaf preview" className="h-40 w-full rounded-xl object-cover border border-farm-border" />
        )}

        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="What do you see? (e.g. yellow curling leaf, brown spots, orange powder)"
          className="farm-input text-xs"
        />

        <button type="submit" disabled={busy} className="farm-btn-primary w-full">
          <Sparkles className="h-4 w-4" />
          {busy ? 'Inspecting leaf...' : 'Check Leaf Health'}
        </button>

        {msg && (
          <div className="rounded-xl bg-green-50 border border-green-200 px-3 py-2 text-xs font-medium text-farm-primary-dark">
            {msg}
          </div>
        )}
      </form>

      {/* Diagnosis Cards — Organic First, Inorganic Last Resort */}
      <div className="space-y-3">
        {checks.map((c, idx) => (
          <StaggerCard key={c.id} index={idx} className="farm-card p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-base font-extrabold text-farm-primary-dark">{c.disease_name}</div>
                <div className="text-[11px] text-farm-muted capitalize">
                  {c.crop_id}
                  {c.organic_options.length > 0 && <> · Severity: <b>{c.severity}</b></>}
                  {c.data_label === 'LIVE_AI' && <> · Confidence {Math.round(c.confidence * 100)}%</>}
                </div>
              </div>
              <DataBadge {...RESULT_BADGE[c.data_label]} />
            </div>

            {c.photo_url && (
              <img src={getAssetUrl(c.photo_url)} alt="Scanned leaf" className="h-36 w-full rounded-xl object-cover" />
            )}
            <p className="text-xs text-farm-muted">{c.symptoms}</p>

            {/* 1. ORGANIC FIRST */}
            {c.organic_options.length > 0 && (
            <div className="rounded-2xl border border-lime-300 bg-lime-50/70 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-lime-900">
                <Sparkles className="h-4 w-4 text-farm-primary" /> 1. {t('organicFirst')}
              </div>
              {c.organic_options.map((opt, i) => (
                <div key={i} className="rounded-xl bg-white/90 border border-lime-200 p-2.5 text-xs">
                  <div className="font-bold text-farm-primary-dark">{opt.name}</div>
                  <div className="text-farm-muted mt-0.5">{opt.dose} · {opt.timing}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Source: {opt.source}</div>
                </div>
              ))}
              {c.data_label !== 'SIMULATED' && (
                <button type="button" onClick={() => void addTask(c.id)} className="farm-btn-primary w-full text-xs">
                  {t('addTreatment')}
                </button>
              )}
            </div>
            )}

            {/* 2. INORGANIC FALLBACK */}
            {c.inorganic_options.length > 0 && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50/70 p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                  <ShieldAlert className="h-4 w-4 text-amber-700" /> 2. {t('inorganicFallback')}
                </div>
                {c.inorganic_options.map((opt, i) => (
                  <div key={i} className="rounded-xl bg-white/90 border border-amber-200 p-2.5 text-xs">
                    <div className="font-bold text-amber-950">{opt.name}</div>
                    <div className="text-amber-900 mt-0.5">{opt.dose}</div>
                    <div className="text-[11px] font-semibold text-red-700 mt-1">{opt.safety_note}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">Source: {opt.source}</div>
                  </div>
                ))}
              </div>
            )}
          </StaggerCard>
        ))}
      </div>
    </PageReveal>
  );
}
