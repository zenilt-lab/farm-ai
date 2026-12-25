import React, { useEffect, useState } from 'react';
import { Camera, ChevronDown } from 'lucide-react';
import { api } from '../api';
import { NeedFarm } from '../components/NeedFarm';
import { PageTitle } from '../components/ui';
import { useI18n } from '../i18n';
import type { Farm, SoilTest } from '../types';

const FIELDS = [
  { id: 'n', key: 'nitrogen_kg_ha', max: 1200, step: 1 },
  { id: 'p', key: 'phosphorus_kg_ha', max: 500, step: 0.1 },
  { id: 'k', key: 'potassium_kg_ha', max: 1500, step: 1 },
  { id: 'ph', key: 'ph', min: 3.5, max: 10.5, step: 0.1 },
] as const;
type Values = Record<(typeof FIELDS)[number]['key'] | 'organic_carbon', string>;
const EMPTY: Values = { nitrogen_kg_ha: '', phosphorus_kg_ha: '', potassium_kg_ha: '', ph: '', organic_carbon: '' };

export function SoilWaterPage({
  farm,
  guided,
  onSavedTest,
}: {
  farm: Farm | null;
  /** Inside the guided start, which has its own title */
  guided?: boolean;
  onSavedTest?: () => void;
}) {
  const { t, day } = useI18n();
  const [tests, setTests] = useState<SoilTest[]>([]);
  const [values, setValues] = useState(EMPTY);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [cardWasRead, setCardWasRead] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = async () => farm && setTests(await api.get<SoilTest[]>(`/farms/${farm.id}/soil-tests`));
  useEffect(() => {
    load().catch(() => undefined);
  }, [farm?.id]);

  if (!farm) return <NeedFarm />;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e: any) {
      setMsg(e?.status ? e.message : t('tryAgain'));
    } finally {
      setBusy(false);
    }
  };

  const scan = (file: File) =>
    run(async () => {
      setMsg(t('readingCard'));
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post<any>(`/farms/${farm.id}/soil-tests/scan-card`, fd);
      const wasRead = res.data_label === 'LIVE_AI';
      setCardWasRead(wasRead);
      if (wasRead) {
        // Clear what the card did not show, so numbers from an earlier card are never mixed in
        setValues(Object.fromEntries(Object.keys(EMPTY).map((k) => [k, String(res.values[k] ?? '')])) as Values);
      }
      setMsg(res.note);
    });

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { organic_carbon, ...needed } = values;
      await api.post(`/farms/${farm.id}/soil-tests`, {
        source: cardWasRead ? 'soil_health_card' : 'manual',
        ...Object.fromEntries(Object.entries(needed).map(([k, v]) => [k, Number(v)])),
        organic_carbon: organic_carbon === '' ? null : Number(organic_carbon),
        soil_texture: farm.soil_type,
        notes: note,
      });
      setValues(EMPTY);
      setNote('');
      setCardWasRead(false);
      setMsg(t('soilSaved'));
      await load();
      onSavedTest?.();
    });
  };

  const field = (name: string, key: keyof Values, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label key={key} className="block">
      <span className="mb-1 block text-base font-semibold">{name}</span>
      <input type="number" inputMode="decimal" min={0} value={values[key]} onChange={(e) => setValues({ ...values, [key]: e.target.value })} className="farm-input" {...props} />
    </label>
  );

  return (
    <div className="space-y-4">
      {guided ? <p className="text-base text-farm-muted">{t('soilBody')}</p> : <PageTitle title={t('soilTitle')} subtitle={t('soilBody')} />}
      <form onSubmit={save} className="farm-card space-y-3 p-4">
        <label className="farm-btn-secondary w-full">
          <Camera className="h-6 w-6" /> {t('scanCard')}
          <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => e.target.files?.[0] && void scan(e.target.files[0])} />
        </label>
        {msg && <p role="status" className="rounded-xl bg-amber-100 p-3 text-base text-amber-900">{msg}</p>}
        {FIELDS.map(({ id, key, ...limits }) => field(t(id), key, { required: true, ...limits }))}
        <details>
          <summary className="flex items-center justify-between py-1 text-base font-semibold text-farm-muted">{t('more')} <ChevronDown className="h-5 w-5" /></summary>
          <div className="mt-2 space-y-3">
            {field(t('oc'), 'organic_carbon', { max: 5, step: 0.01 })}
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('labName')} aria-label={t('labName')} className="farm-input" />
          </div>
        </details>
        <button type="submit" disabled={busy} className="farm-btn-primary w-full">{t(busy ? 'saving' : 'saveSoil')}</button>
      </form>

      {tests.length > 0 && (
        <section className="farm-card p-4">
          <h2 className="text-lg font-bold">{t('oldTests')}</h2>
          {tests.map((s) => (
            <div key={s.id} className="border-t border-farm-border py-2 text-base first-of-type:border-0">
              <div className="text-farm-muted">{day(s.tested_on)}</div>
              <b>N {s.nitrogen_kg_ha} · P {s.phosphorus_kg_ha} · K {s.potassium_kg_ha} · pH {s.ph}</b>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
