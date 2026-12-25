import React, { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { api } from '../api';
import { BACK, goBack, useBack } from '../back';
import { farmBody, farmForm, OwnerFields } from '../components/FarmFields';
import { LandCheck, saveWater } from '../components/LandCheck';
import { useI18n } from '../i18n';
import type { Farm } from '../types';
import type { NearbyWater } from '../water';
import { CropChoicePage } from './CropChoicePage';
import { MapFarmPage } from './MapFarmPage';
import { SoilWaterPage } from './SoilWaterPage';

const STEPS = ['stepFarm', 'stepOwner', 'stepWater', 'stepSoilTest', 'stepPlots', 'stepCrop'] as const;
const [FARM, OWNER, WATER, SOIL_TEST, PLOTS, CROP] = STEPS;

/**
 * Leads the farmer from the map to the first crop, one question at a time.
 * Progress is saved on the farm, so it continues where it stopped.
 */
export function SetupPage({
  farm,
  onSaved,
  onPlanCreated,
}: {
  farm: Farm | null;
  onSaved: (f: Farm) => void;
  onPlanCreated: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [index, setIndex] = useState(farm && farm.boundary_geojson.length >= 3 ? Math.min(farm.setup_step ?? 1, STEPS.length - 1) : 0);
  const [form, setForm] = useState(() => farmForm(farm));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [water, setWater] = useState<NearbyWater[]>([]);
  const [landKnown, setLandKnown] = useState(false);
  const step = STEPS[index];
  useBack(BACK.page, index > 0, () => { setFailed(false); setIndex(index - 1); window.scrollTo(0, 0); });

  const next = async (answers: object = {}) => {
    setBusy(true);
    setFailed(false);
    try {
      if (step === WATER) await saveWater(farm!.id, water, (w) => w.name || t(w.kind));
      onSaved(await api.patch<Farm>(`/farms/${farm!.id}`, { ...answers, setup_step: Math.max(index + 1, farm!.setup_step ?? 1) }));
      setIndex(index + 1);
      window.scrollTo(0, 0);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const nextButton = (label: string, answers?: object, disabled = false) => (
    <button type="button" disabled={busy || disabled} onClick={() => void next(answers)} className="farm-btn-primary w-full text-lg">
      {busy ? t('saving') : label}
    </button>
  );

  return (
    <div className="space-y-4">
      <div>
        <div className="flex min-h-[44px] items-center gap-2 text-base font-semibold text-farm-muted">
          {index > 0 && (
            <button type="button" onClick={goBack} aria-label={t('back')} className="-ml-2 p-2.5">
              <ArrowLeft className="h-6 w-6" />
            </button>
          )}
          {t('stepOf', { n: index + 1, total: STEPS.length })}
        </div>
        <div className="flex gap-1.5" aria-hidden>
          {STEPS.map((s, i) => <span key={s} className={`h-2 flex-1 rounded-full ${i <= index ? 'bg-farm-primary' : 'bg-green-200'}`} />)}
        </div>
        <h1 className="mt-4 text-2xl font-extrabold">{t(step)}</h1>
      </div>

      {failed && <p role="alert" className="rounded-xl bg-amber-100 p-4 text-base">{t('tryAgain')}</p>}

      {step === FARM && <MapFarmPage farm={farm} onKeepBorder={() => setIndex(1)} onSaved={(f) => { onSaved(f); setIndex(1); }} onDeleted={() => undefined} />}
      {step === OWNER && (
        <>
          <OwnerFields form={form} onChange={setForm} />
          {nextButton(t('next'), farmBody(form), !form.ownership)}
        </>
      )}
      {step === WATER && farm && (
        <>
          <LandCheck farm={farm} form={form} answered={(farm.setup_step ?? 1) > index} onChange={setForm} onWater={setWater} onReady={setLandKnown} />
          {nextButton(t('next'), farmBody(form), !landKnown)}
        </>
      )}
      {step === SOIL_TEST && (
        <>
          <SoilWaterPage farm={farm} guided onSavedTest={() => void next()} />
          <button type="button" disabled={busy} onClick={() => void next()} className="farm-btn-secondary w-full text-lg">{t('skip')}</button>
        </>
      )}
      {step === PLOTS && farm && (
        <MapFarmPage
          farm={farm}
          guidedNext={nextButton(t(farm.plots.length ? 'next' : 'noPlotsNext'))}
          onSaved={onSaved}
          onDeleted={() => undefined}
        />
      )}
      {step === CROP && <CropChoicePage farm={farm} guided onPlanCreated={onPlanCreated} />}
    </div>
  );
}
