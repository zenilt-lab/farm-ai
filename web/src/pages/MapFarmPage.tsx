import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Footprints, Grid2x2Plus, Hand, MapPin, MapPinPlus, PencilRuler, Trash2, Undo2, Waves } from 'lucide-react';
import { api, getAssetUrl } from '../api';
import { BACK, useBack } from '../back';
import { FarmMap } from '../components/FarmMap';
import { CornerPanel } from '../components/CornerPanel';
import { PlaceSearch } from '../components/PlaceSearch';
import { VillageCheck } from '../components/VillageCheck';
import { WalkPanel } from '../components/WalkPanel';
import { areaHa, crossesItself, distanceM, keepInside, leavesFarm, type GpsFix, type LatLng } from '../geo';
import { watchGps, type GpsProblem } from '../gps';
import { FarmFields, farmBody, farmForm, OwnerFields, Select } from '../components/FarmFields';
import { LandCheck, saveWater } from '../components/LandCheck';
import { useI18n } from '../i18n';
import type { Farm, Landmark, Plot } from '../types';
import type { NearbyWater } from '../water';

const GUJARAT: LatLng = [22.3, 71.2];
const METHODS = ['drip', 'flood', 'sprinkler', 'organic', 'natural', 'polyhouse'] as const;
const SMALLEST_PLOT_HA = 0.002; // 20 square metres
const SMALL_FOR_GPS_HA = 0.04; // 400 square metres: the farmer should compare the corners with the photo
const PLACES = ['well', 'borewell', 'tank', 'pond', 'river', 'canal', 'shed', 'pump', 'gate'] as const;

/** What is being marked: the farm itself, a new plot, or an existing plot */
type Target = 'farm' | 'newPlot' | Plot;
type Step = 'view' | 'choose' | 'tap' | 'walk' | 'corners' | 'check' | 'place';

function nextPlotName(word: string, plots: Plot[]) {
  const used = new Set(plots.map((p) => p.name));
  const letters = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', (c) => `${word} ${c}`);
  return letters.find((name) => !used.has(name)) ?? `${word} ${plots.length + 1}`;
}

/** Village and district for a map position. The farm still saves if this fails. */
async function findPlaceName([lat, lon]: LatLng) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&zoom=14&accept-language=en&lat=${lat}&lon=${lon}`;
    const { address: a = {} } = await (await fetch(url)).json();
    return {
      village: a.village || a.town || a.hamlet || a.suburb || a.city || '',
      district: a.state_district || a.county || '',
      ...(a.state && { state: a.state }),
    };
  } catch {
    return {};
  }
}

export function MapFarmPage({
  farm,
  guidedNext,
  onKeepBorder,
  onSaved,
  onDeleted,
}: {
  /** Empty while adding a new farm */
  farm: Farm | null;
  /** Set in the plots step of the guided start: shows only the plots, then this button */
  guidedNext?: React.ReactNode;
  /** Set in the first step of the guided start: opens on drawing the border, and this leaves an existing one as it is */
  onKeepBorder?: () => void;
  onSaved: (f: Farm) => void;
  onDeleted: () => void;
}) {
  const { t, formatArea } = useI18n();
  const hasBorder = (farm?.boundary_geojson.length ?? 0) >= 3;
  const [target, setTarget] = useState<Target>('farm');
  const [step, setStep] = useState<Step>(hasBorder && !onKeepBorder ? 'view' : 'choose');
  const [draft, setDraft] = useState<LatLng[]>([]);
  const [track, setTrack] = useState<LatLng[]>([]);
  const [fit, setFit] = useState<LatLng[] | undefined>(() =>
    hasBorder ? farm!.boundary_geojson : farm ? [[farm.latitude, farm.longitude]] : undefined
  );

  const [fix, setFix] = useState<GpsFix | null>(null);
  const [gpsProblem, setGpsProblem] = useState<GpsProblem | null>(null);
  const [follow, setFollow] = useState(!hasBorder);

  const [placeKind, setPlaceKind] = useState<Landmark['kind']>('well');
  const [name, setName] = useState(farm?.name ?? '');
  const [form, setForm] = useState(() => farmForm(farm));
  const [plotForm, setPlotForm] = useState({ name: '', farming_method: 'drip' });
  const [checkingLand, setCheckingLand] = useState(false);
  const [water, setWater] = useState<NearbyWater[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(
    () =>
      watchGps(
        (f) => {
          setFix(f);
          setGpsProblem(null);
        },
        setGpsProblem
      ),
    []
  );

  const base = `/farms/${farm?.id}`;
  const border = useMemo(() => (target === 'farm' && step !== 'view' ? [] : farm?.boundary_geojson ?? []), [farm, target, step]);
  const plots = useMemo(
    () => (farm?.plots ?? []).filter((p) => step === 'view' || typeof target === 'string' || p.id !== target.id),
    [farm, target, step]
  );
  const crossing = useMemo(() => draft.length > 3 && crossesItself(draft), [draft]);

  // A plot is a part of the farm, so its corners can never be outside the farm border
  const farmBorder = target !== 'farm' && hasBorder ? farm!.boundary_geojson : null;
  const outside = useMemo(
    () => !!farmBorder && draft.length > 2 && (areaHa(draft) < SMALLEST_PLOT_HA || leavesFarm(draft, farmBorder)),
    [draft, farmBorder]
  );
  const place = (pt: LatLng) => {
    const kept = farmBorder ? keepInside(pt, farmBorder) : pt;
    setMsg(kept === pt ? '' : t('movedToBorder'));
    return kept;
  };
  const problem = crossing ? 'crossing' : outside ? 'plotOutside' : null;

  const start = (next: Target) => {
    setTarget(next);
    setDraft([]);
    setMsg('');
    setStep('choose');
    if (next !== 'farm') {
      setFollow(false);
      setFit([...farm!.boundary_geojson]);
      setPlotForm(
        next === 'newPlot'
          ? { name: nextPlotName(t('plot'), farm!.plots), farming_method: 'drip' }
          : { name: next.name, farming_method: next.farming_method }
      );
    }
  };

  const stop = () => {
    setDraft([]);
    setTrack([]);
    if (hasBorder && onKeepBorder) onKeepBorder();
    else setStep(hasBorder ? 'view' : 'choose');
  };

  // The step before. A walk or corners marked by GPS stay saved, and continue when the farmer comes back.
  const canStepBack = step !== 'view' && (step !== 'choose' || (hasBorder && !onKeepBorder));
  useBack(BACK.part, canStepBack, () => {
    if (step === 'choose' || step === 'place') return stop();
    if (step === 'check' && !track.length) return setStep('tap');
    if ((step === 'check' || (step === 'tap' && draft.length > 0)) && !window.confirm(t('leaveDrawing'))) return;
    setDraft([]);
    setTrack([]);
    setMsg('');
    setStep('choose');
  });
  useBack(BACK.part, step === 'view' && checkingLand, () => setCheckingLand(false));

  /** Runs a save, and shows the reason if it fails */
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

  const reload = async () => onSaved(await api.get<Farm>(base));

  const saveFarm = () =>
    run(async () => {
      const body = {
        ...(farm && farmBody(form)),
        name: name.trim() || t('newFarm'),
        ...(draft.length >= 3 && { boundary_geojson: draft, mapping_method: track.length ? 'gps_walk' : 'manual' }),
        ...(!farm && { latitude: draft[0][0], longitude: draft[0][1] }),
        ...(!farm?.village && draft.length >= 3 && (await findPlaceName(draft[0]))),
      };
      if (farm && checkingLand) await saveWater(farm.id, water, (w) => w.name || t(w.kind));
      const saved = farm ? await api.patch<Farm>(base, body) : await api.post<Farm>('/farms', body);
      onSaved(saved);
      setFit(saved.boundary_geojson);
      setTrack([]);
      setDraft([]);
      setStep('view');
      setCheckingLand(false);
      setMsg(`${t('farmSaved')}: ${formatArea(saved.area_ha)}`);
    });

  const savePlot = () =>
    run(async () => {
      const body = { ...plotForm, name: plotForm.name.trim() || nextPlotName(t('plot'), farm!.plots), boundary_geojson: draft };
      const plot =
        typeof target === 'string'
          ? await api.post<Plot>(`${base}/plots`, body)
          : await api.patch<Plot>(`${base}/plots/${target.id}`, body);
      await reload();
      stop();
      setMsg(`${t('plotSaved')}: ${plot.name}, ${formatArea(plot.area_ha)}`);
    });

  const remove = (path: string) => {
    if (window.confirm(t('deleteSure'))) void run(async () => { await api.del(`${base}/${path}`); await reload(); });
  };

  const onTap = (pt: LatLng) => {
    if (step === 'tap') {
      const corner = place(pt);
      setDraft((d) => [...d, corner]);
    }
    if (step === 'place' && !busy) {
      void run(async () => {
        await api.post(`${base}/landmarks`, { kind: placeKind, label: t(placeKind), latitude: pt[0], longitude: pt[1] });
        await reload();
        setStep('view');
      });
    }
  };

  const moveCorner = (i: number, pt: LatLng) => {
    const corner = place(pt);
    setDraft((d) => d.map((p, j) => (j === i ? corner : p)));
  };

  const walked = (corners: LatLng[]) => {
    const kept = farmBorder ? corners.map((p) => keepInside(p, farmBorder)) : corners;
    setDraft(kept.filter((p, i) => distanceM(p, kept[(i + 1) % kept.length]) > 0.5));
    setFit(farmBorder ? [...farmBorder] : corners);
    setFollow(false);
    setStep('check');
  };

  const finishCorners = (corners: LatLng[]) => {
    setTrack(corners); // marked by GPS, like a walk
    walked(corners);
  };

  const change = (next: Step) => {
    setDraft([]);
    setTrack([]);
    setFollow(next !== 'tap');
    setStep(next);
  };
  const workId = `${farm?.id ?? 'new'}_${typeof target === 'string' ? target : target.id}`;
  const checkText = problem ?? (track.length && areaHa(draft) < SMALL_FOR_GPS_HA ? 'checkSmall' : 'dragHint');

  const nameField = (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-farm-muted">{t('farmName')}</span>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('newFarm')} className="farm-input" />
    </label>
  );

  const bigChoice = 'farm-card flex w-full items-center gap-4 p-4 text-left active:scale-[0.98] transition';

  return (
    <div className="space-y-3">
      {target === 'farm' && (step === 'choose' || step === 'tap') && (
        <PlaceSearch
          near={fix ? [fix.lat, fix.lng] : farm ? [farm.latitude, farm.longitude] : null}
          onPick={([lat, lng]) => {
            setFollow(false);
            setFit([[lat - 0.006, lng - 0.006], [lat + 0.006, lng - 0.006], [lat + 0.006, lng + 0.006]]); // the village and its fields
          }}
        />
      )}

      <FarmMap
        center={farm ? [farm.latitude, farm.longitude] : fix ? [fix.lat, fix.lng] : GUJARAT}
        fit={fit}
        boundary={border}
        dimOutside={!!farmBorder && step !== 'view' && step !== 'place'}
        plots={plots}
        places={farm?.landmarks}
        draft={step === 'tap' || step === 'corners' || step === 'check' ? draft : undefined}
        track={step === 'walk' ? track : undefined}
        me={fix}
        follow={follow}
        overlayUrl={farm?.land_plan_photo_url ? getAssetUrl(farm.land_plan_photo_url) : null}
        onTap={onTap}
        onDraftMove={step === 'tap' || step === 'check' ? moveCorner : undefined}
        onLocate={() => setFollow(true)}
        onUserPan={() => setFollow(false)}
        className={step === 'view' || step === 'check' ? 'h-[42vh]' : 'h-[52vh]'}
      />

      {gpsProblem && (follow || step === 'walk' || step === 'corners') && (
        <div className="rounded-xl bg-amber-100 px-4 py-3 text-base text-amber-900">
          {t(gpsProblem === 'blocked' ? 'gpsBlocked' : 'gpsSearching')}
        </div>
      )}
      {msg && <div role="status" className="rounded-xl bg-green-100 px-4 py-3 text-base font-semibold text-farm-primary-dark">{msg}</div>}

      {step === 'choose' && (
        <div className="space-y-2.5">
          <h2 className="text-lg font-bold">{t(target === 'farm' ? 'howToMark' : 'howToMarkPlot')}</h2>
          <button type="button" className={bigChoice} onClick={() => { setFollow(true); setStep('walk'); }}>
            <Footprints className="h-10 w-10 shrink-0 text-orange-600" />
            <span>
              <span className="block text-lg font-bold">{t('walkIt')}</span>
              <span className="text-base text-farm-muted">{t('walkHint')}</span>
            </span>
          </button>
          <button type="button" className={bigChoice} onClick={() => change('corners')}>
            <MapPin className="h-10 w-10 shrink-0 text-blue-600" />
            <span>
              <span className="block text-lg font-bold">{t('cornersIt')}</span>
              <span className="text-base text-farm-muted">{t('cornersHint')}</span>
            </span>
          </button>
          <button type="button" className={bigChoice} onClick={() => { setFollow(false); setStep('tap'); }}>
            <Hand className="h-10 w-10 shrink-0 text-farm-primary" />
            <span>
              <span className="block text-lg font-bold">{t('tapIt')}</span>
              <span className="text-base text-farm-muted">{t('tapHint')}</span>
            </span>
          </button>
          {hasBorder && (
            <button type="button" onClick={stop} className="w-full py-2 text-base font-semibold text-farm-muted">{t('cancel')}</button>
          )}
        </div>
      )}

      {step === 'tap' && (
        <div className="farm-card space-y-3 p-4">
          <p className="text-base">{t(problem ?? (draft.length < 3 ? farmBorder ? 'tapPlotCorners' : 'tapCorners' : 'dragHint'))}</p>
          <div className="flex justify-between text-base font-bold">
            <span>{t('corners')}: {draft.length}</span>
            <span>{formatArea(areaHa(draft))}</span>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => (draft.length ? setDraft(draft.slice(0, -1)) : setStep('choose'))} className="farm-btn-secondary flex-1">
              <Undo2 className="h-5 w-5" /> {t(draft.length ? 'undo' : 'back')}
            </button>
            <button type="button" disabled={draft.length < 3 || !!problem} onClick={() => setStep('check')} className="farm-btn-primary flex-1">
              {t('next')}
            </button>
          </div>
        </div>
      )}

      {step === 'walk' && (
        <WalkPanel
          id={workId}
          fix={fix}
          onTrack={setTrack}
          onBack={() => { setTrack([]); setStep('choose'); }}
          onFinish={walked}
          onCornersInstead={() => change('corners')}
          onTapInstead={() => change('tap')}
        />
      )}

      {step === 'corners' && (
        <CornerPanel
          id={workId}
          fix={fix}
          onCorners={setDraft}
          onFinish={finishCorners}
          onTapInstead={() => change('tap')}
          onBack={() => { setDraft([]); setStep('choose'); }}
        />
      )}

      {step === 'check' && (
        <div className="farm-card space-y-3 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">{t('checkBorder')}</h2>
            <span className="text-lg font-extrabold text-farm-primary">{formatArea(areaHa(draft))}</span>
          </div>
          <p className={`text-base ${problem ? 'font-semibold text-red-700' : 'text-farm-muted'}`}>{t(checkText)}</p>
          {target === 'farm' && draft.length > 2 && <VillageCheck at={draft[0]} />}
          {target === 'farm' ? nameField : (
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-farm-muted">{t('plotName')}</span>
                <input value={plotForm.name} onChange={(e) => setPlotForm({ ...plotForm, name: e.target.value })} className="farm-input" />
              </label>
              <Select name={t('method')} value={plotForm.farming_method} options={METHODS} onChange={(farming_method) => setPlotForm({ ...plotForm, farming_method })} />
            </div>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => { setDraft([]); setTrack([]); setStep('choose'); }} className="farm-btn-secondary flex-1">{t('redo')}</button>
            <button type="button" disabled={busy || draft.length < 3 || !!problem} onClick={() => void (target === 'farm' ? saveFarm() : savePlot())} className="farm-btn-primary flex-1">
              {t(busy ? 'saving' : target === 'farm' ? 'saveFarm' : 'savePlot')}
            </button>
          </div>
        </div>
      )}

      {step === 'place' && (
        <div className="farm-card space-y-3 p-4">
          <div className="grid grid-cols-3 gap-2">
            {PLACES.map((k) => (
              <button key={k} type="button" onClick={() => setPlaceKind(k)} className={`${k === placeKind ? 'farm-btn-primary' : 'farm-btn-secondary'} px-2`}>
                {t(k)}
              </button>
            ))}
          </div>
          <p className="text-base font-semibold">{t('placeHint')}</p>
          <button type="button" onClick={stop} className="w-full py-2 text-base font-semibold text-farm-muted">{t('cancel')}</button>
        </div>
      )}

      {step === 'view' && farm && (
        <>
          {!guidedNext && <div className="flex items-center justify-between px-1">
            <div>
              <h1 className="text-xl font-extrabold">{farm.name}</h1>
              <p className="text-base text-farm-muted">{[farm.village, farm.district].filter(Boolean).join(', ')}</p>
            </div>
            <span className="text-lg font-extrabold text-farm-primary">{formatArea(farm.area_ha)}</span>
          </div>}
          {!guidedNext && <VillageCheck at={[farm.latitude, farm.longitude]} />}

          <section className="farm-card space-y-2 p-4">
            <h2 className="text-lg font-bold">{t('plots')}</h2>
            {farm.plots.length === 0 && <p className="text-base text-farm-muted">{t('noPlots')}</p>}
            {farm.plots.map((p) => (
              <div key={p.id} className="flex items-center gap-1 rounded-xl bg-farm-bg py-1 pl-3 pr-1">
                <button type="button" className="min-w-0 flex-1 py-1 text-left" onClick={() => p.boundary_geojson.length && setFit([...p.boundary_geojson])}>
                  <div className="truncate text-base font-bold">{p.name}</div>
                  <div className="text-sm text-farm-muted">{formatArea(p.area_ha)}</div>
                  {hasBorder && p.boundary_geojson.length > 2 && leavesFarm(p.boundary_geojson, farm.boundary_geojson) && (
                    <div className="text-sm font-semibold text-red-700">{t('plotOutside')}</div>
                  )}
                </button>
                <button type="button" onClick={() => start(p)} className="p-3 text-base font-semibold text-farm-primary">{t('edit')}</button>
                <button type="button" onClick={() => remove(`plots/${p.id}`)} aria-label={`${t('remove')} ${p.name}`} className="p-3 text-red-600">
                  <Trash2 className="h-5 w-5" />
                </button>
              </div>
            ))}
            <button type="button" onClick={() => start('newPlot')} className="farm-btn-primary w-full">
              <Grid2x2Plus className="h-5 w-5" /> {t('addPlot')}
            </button>
          </section>

          {guidedNext ?? <>
          <button type="button" onClick={() => { setMsg(''); setStep('place'); }} className="farm-btn-secondary w-full">
            <MapPinPlus className="h-5 w-5" /> {t('addPlace')}
          </button>
          <button type="button" onClick={() => start('farm')} className="farm-btn-secondary w-full">
            <PencilRuler className="h-5 w-5" /> {t('changeBorder')}
          </button>

          <details className="farm-card group p-4">
            <summary className="flex items-center justify-between text-base font-bold">
              {t('farmDetails')} <ChevronDown className="h-5 w-5 transition group-open:rotate-180" />
            </summary>
            <div className="mt-3 space-y-3">
              {nameField}
              {checkingLand ? (
                <>
                  <OwnerFields form={form} onChange={setForm} />
                  <LandCheck farm={farm} form={form} answered onChange={setForm} onWater={setWater} onReady={() => undefined} />
                </>
              ) : (
                <>
                  <FarmFields form={form} onChange={setForm} />
                  {hasBorder && (
                    <button type="button" onClick={() => setCheckingLand(true)} className="farm-btn-secondary w-full">
                      <Waves className="h-5 w-5" /> {t('findWaterSoil')}
                    </button>
                  )}
                </>
              )}
              <button type="button" disabled={busy} onClick={() => void saveFarm()} className="farm-btn-primary w-full">{t('save')}</button>
              {farm.landmarks.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-farm-muted">{t('places')}</h3>
                  {farm.landmarks.map((lm) => (
                    <div key={lm.id} className="flex items-center justify-between text-base">
                      {lm.label}
                      <button type="button" onClick={() => remove(`landmarks/${lm.id}`)} aria-label={`${t('remove')} ${lm.label}`} className="p-3 text-red-600">
                        <Trash2 className="h-5 w-5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <Link to="/soil" className="farm-btn-secondary w-full">{t('addSoilTest')}</Link>
              <label className="farm-btn-secondary w-full">
                {t('uploadPlan')}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const fd = new FormData();
                    fd.append('file', file);
                    void run(async () => onSaved(await api.post<Farm>(`${base}/land-plan`, fd)));
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => window.confirm(t('deleteFarmSure')) && void run(async () => { await api.del(base); onDeleted(); })}
                className="w-full py-3 text-base font-semibold text-red-700"
              >
                {t('deleteFarm')}
              </button>
            </div>
          </details>
          </>}
        </>
      )}
    </div>
  );
}
