import React, { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import { api, getAssetUrl } from '../api';
import { NeedFarm } from '../components/NeedFarm';
import { Badge, Choices, PageTitle } from '../components/ui';
import { CROP_NAMES } from '../crops';
import { useI18n } from '../i18n';
import { photoProblem, type PhotoProblem } from '../photoCheck';
import type { Farm, LeafCheck } from '../types';

const RESULT = {
  LIVE_AI: { tone: 'good', text: 'aiCheck' },
  NOTE_MATCH: { tone: 'care', text: 'noteCheck' },
  NOT_IDENTIFIED: { tone: 'bad', text: 'notIdentified' },
  SIMULATED: { tone: 'bad', text: 'oldSample' },
} as const;

export function CropHealthPage({
  farm,
  cropId: plannedCrop = 'wheat',
  onPlanReload,
}: {
  farm: Farm | null;
  cropId?: string;
  onPlanReload: () => Promise<void>;
}) {
  const { lang, t } = useI18n();
  const [checks, setChecks] = useState<LeafCheck[]>([]);
  const [cropId, setCropId] = useState(plannedCrop);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [unclear, setUnclear] = useState<PhotoProblem | null>(null);
  const [compared, setCompared] = useState<Record<number, boolean>>({}); // does the plant look like the answer?
  const [toCompare, setToCompare] = useState<number | null>(null);

  const load = async () => farm && setChecks(await api.get<LeafCheck[]>(`/farms/${farm.id}/leaf-checks`));
  useEffect(() => {
    load().catch(() => undefined);
  }, [farm?.id]);

  if (!farm) return <NeedFarm />;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMsg('');
    try {
      await action();
    } catch (e: any) {
      setMsg(e?.status ? e.message : t('tryAgain'));
    } finally {
      setBusy(false);
    }
  };

  const check = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const fd = new FormData();
      fd.append('crop_id', cropId);
      fd.append('farmer_note', note);
      fd.append('language', lang);
      if (photo) fd.append('photo', photo.file);
      const result = await api.post<LeafCheck>(`/farms/${farm.id}/leaf-check`, fd);
      setNote('');
      setPhoto(null);
      if (result.data_label === 'LIVE_AI' && result.organic_options.length) setToCompare(result.id);
      await load();
      setMsg(result.data_label === 'NOT_IDENTIFIED' ? result.symptoms : t('leafFound'));
    });
  };

  /** A new answer shows its cure only after the farmer compared the signs with the plant */
  const showCure = (c: LeafCheck) => compared[c.id] ?? c.id !== toCompare;

  const addTask = (id: number) =>
    run(async () => {
      await api.post(`/leaf-checks/${id}/add-treatment-task`);
      await onPlanReload();
      setMsg(t('treatmentAdded'));
    });

  return (
    <div className="space-y-4">
      <PageTitle title={t('leafTitle')} subtitle={t('leafBody')} />

      <form onSubmit={check} className="farm-card space-y-3 p-4">
        <Choices value={cropId} onChange={setCropId} options={Object.entries(CROP_NAMES).map(([value, name]) => ({ value, label: name[lang] }))} />
        <label className="flex min-h-[9rem] cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border-2 border-dashed border-farm-secondary bg-farm-bg text-lg font-bold">
          {photo ? <span className={`relative block w-full ${busy ? 'scanning' : ''}`}><img src={photo.url} alt="" className="h-52 w-full object-cover" /></span> : <><Camera className="h-12 w-12 text-farm-primary" /> {t('takePhoto')}</>}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ''; // so that the same photo can be chosen again
              if (!file) return;
              setPhoto({ file, url: URL.createObjectURL(file) });
              setUnclear(null);
              void photoProblem(file).then(setUnclear);
            }}
          />
        </label>
        {photo && unclear && <p role="alert" className="rounded-xl bg-amber-100 p-3 text-base font-semibold text-amber-900">{t(unclear)}</p>}
        {!photo && <p className="text-base text-farm-muted">{t('photoTip')}</p>}
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('whatSee')} aria-label={t('whatSee')} className="farm-input" />
        <button type="submit" disabled={busy || (!photo && !note.trim())} className="farm-btn-primary w-full">{t(busy ? 'checking' : 'checkLeaf')}</button>
        {msg && <p role="status" className="rounded-xl bg-green-100 p-3 text-base">{msg}</p>}
      </form>

      {checks.length > 0 && <h2 className="text-xl font-extrabold">{t('oldChecks')}</h2>}
      {checks.map((c) => (
        <article key={c.id} className="farm-card space-y-3 p-4">
          <div>
            <Badge tone={RESULT[c.data_label].tone}>{t(RESULT[c.data_label].text)}</Badge>
            <h3 className="mt-1 text-xl font-extrabold">{c.disease_name}</h3>
          </div>
          {c.photo_url && <img src={getAssetUrl(c.photo_url)} alt="" loading="lazy" className="h-40 w-full rounded-2xl object-cover" />}
          <p className="text-base text-farm-muted">{c.symptoms}</p>

          {c.id === toCompare && compared[c.id] === undefined && (
            <div className="space-y-2 rounded-2xl border-2 border-amber-400 bg-amber-50 p-3">
              <p className="text-lg font-bold">{t('looksSame')}</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setCompared({ ...compared, [c.id]: false })} className="farm-btn-secondary flex-1">{t('no')}</button>
                <button type="button" onClick={() => setCompared({ ...compared, [c.id]: true })} className="farm-btn-primary flex-1">{t('yes')}</button>
              </div>
            </div>
          )}
          {compared[c.id] === false && <p className="rounded-2xl bg-amber-50 p-3 text-base font-semibold">{t('notSame')}</p>}

          {showCure(c) && c.organic_options.length > 0 && (
            <div className="space-y-2 rounded-2xl bg-lime-50 p-3">
              <h4 className="text-lg font-bold text-lime-900">{t('organicFirst')}</h4>
              {c.organic_options.map((o) => (
                <div key={o.name} className="text-base">
                  <b>{o.name}</b>
                  <div>{o.dose}. {o.timing}</div>
                </div>
              ))}
              {c.data_label !== 'SIMULATED' && (
                <button type="button" disabled={busy} onClick={() => void addTask(c.id)} className="farm-btn-primary w-full">{t('addTreatment')}</button>
              )}
            </div>
          )}

          {showCure(c) && c.inorganic_options.length > 0 && (
            <details className="rounded-2xl bg-amber-50 p-3">
              <summary className="text-base font-bold text-amber-900">{t('inorganicFallback')} ▾</summary>
              {c.inorganic_options.map((o) => (
                <div key={o.name} className="mt-2 text-base">
                  {o.when && <p className="mb-2 font-semibold">{o.when}</p>}
                  <b>{o.name}</b>
                  <div>{o.dose}</div>
                  <div className="font-semibold text-red-700">{o.safety_note}</div>
                </div>
              ))}
            </details>
          )}
          {showCure(c) && c.data_label !== 'SIMULATED' && c.organic_options.length > 0 && c.inorganic_options.length === 0 && (
            <p className="rounded-2xl bg-amber-50 p-3 text-base">{t('noMedicine')}</p>
          )}
        </article>
      ))}
    </div>
  );
}
