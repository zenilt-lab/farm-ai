import React, { useEffect, useMemo, useState } from 'react';
import { Check, CloudRain, Droplets, LoaderCircle, Pencil, Waves, X } from 'lucide-react';
import { api } from '../api';
import { BACK, useBack } from '../back';
import { distanceM } from '../geo';
import { useI18n } from '../i18n';
import { findDistrict, type District, type Soil, type WaterSource } from '../land';
import type { StringKey } from '../strings';
import type { Farm, Landmark } from '../types';
import { findWater, type NearbyWater, type WaterSearch } from '../water';
import { AMOUNTS, Select, SOILS, WATER, type FarmForm } from './FarmFields';
import { FarmMap } from './FarmMap';

export const SOIL_COLOR: Record<Soil, string> = {
  black_cotton: '#3B3431', loamy: '#A9794A', clay_loam: '#7A5C45', sandy_loam: '#DDBB82', alluvial: '#B9A68A', red_soil: '#A5472B',
};
const CANAL_USED_M = 300; // a canal this close probably waters the farm
const SAME_PLACE_M = 60;

/** Saves the water the farmer said yes to as places on the farm map. Water that is already there is not saved twice. */
export async function saveWater(farmId: number, water: NearbyWater[], nameOf: (w: NearbyWater) => string) {
  if (!water.length) return;
  const { landmarks } = await api.get<Farm>(`/farms/${farmId}`);
  for (const w of water) {
    if (landmarks.some((l) => l.kind === w.kind && distanceM([l.latitude, l.longitude], w.at) < SAME_PLACE_M)) continue;
    await api.post(`/farms/${farmId}/landmarks`, { kind: w.kind, label: nameOf(w), latitude: w.at[0], longitude: w.at[1] });
  }
}

/** Shows what the app thinks and why. The farmer says yes, or picks the right one. */
function GuessCard<K extends StringKey>({
  question,
  guess,
  reason,
  value,
  options,
  look,
  onAnswer,
}: {
  question: string;
  guess: K | null;
  reason: string;
  /** Empty until the farmer has answered */
  value: K | null;
  options: readonly K[];
  look: (option: K) => { mark: React.ReactNode; hint?: string };
  onAnswer: (v: K) => void;
}) {
  const { t } = useI18n();
  const [choosing, setChoosing] = useState(false);
  const shown = value ?? guess;
  useBack(BACK.overlay, choosing, () => setChoosing(false));

  const line = (option: K) => {
    const { mark, hint } = look(option);
    return (
      <>
        {mark}
        <span>
          <span className="block text-lg font-bold">{t(option)}</span>
          {hint && <span className="block text-base font-normal text-farm-muted">{hint}</span>}
        </span>
      </>
    );
  };

  return (
    <section className="farm-card space-y-3 p-4">
      <h2 className="text-lg font-bold">{question}</h2>
      {choosing || !shown ? (
        <div className="space-y-2">
          {options.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => { onAnswer(option); setChoosing(false); }}
              className={`flex w-full items-center gap-3 rounded-2xl border-2 bg-white p-3 text-left ${option === shown ? 'border-farm-primary' : 'border-farm-border'}`}
            >
              {line(option)}
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="flex items-center gap-3">
            {line(shown)}
            {value && <Check aria-hidden className="ml-auto h-8 w-8 shrink-0 rounded-full bg-green-100 p-1 text-farm-primary" />}
          </div>
          {shown === guess && <p className="text-base text-farm-muted">{reason}</p>}
          {value ? (
            <button type="button" onClick={() => setChoosing(true)} className="flex min-h-[44px] items-center gap-2 text-base font-semibold text-farm-primary">
              <Pencil className="h-5 w-5" /> {t('change')}
            </button>
          ) : (
            <>
              <p className="text-base font-bold">{t('isThisRight')}</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => onAnswer(shown)} className="farm-btn-primary flex-1"><Check className="h-5 w-5" /> {t('yes')}</button>
                <button type="button" onClick={() => setChoosing(true)} className="farm-btn-secondary flex-1"><Pencil className="h-5 w-5" /> {t('noChange')}</button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Looks for water around the farm and guesses the soil, then asks the farmer.
 * Nothing is a fact until the farmer says yes.
 */
export function LandCheck({
  farm,
  form,
  answered,
  onChange,
  onWater,
  onReady,
}: {
  farm: Farm;
  form: FarmForm;
  /** True when soil and water were chosen before, so they are shown as answers */
  answered: boolean;
  onChange: (f: FarmForm) => void;
  onWater: (confirmed: NearbyWater[]) => void;
  /** Called when both questions have an answer */
  onReady: (ready: boolean) => void;
}) {
  const { t, lang } = useI18n();
  const borderKey = JSON.stringify(farm.boundary_geojson);
  const border = useMemo(() => farm.boundary_geojson, [borderKey]); // stays the same when only the weather of the farm is updated
  const [search, setSearch] = useState<WaterSearch | null>(null);
  const [round, setRound] = useState(0);
  const [replies, setReplies] = useState<Record<number, boolean>>({});
  const [district, setDistrict] = useState<District | null>(null);
  const [soilKnown, setSoilKnown] = useState(answered);
  const [sourceKnown, setSourceKnown] = useState(answered);

  useEffect(() => {
    let gone = false;
    setSearch(null);
    setReplies({});
    onWater([]);
    void findWater(border).then((result) => !gone && setSearch(result));
    return () => { gone = true; };
  }, [border, round]);

  useEffect(() => {
    // Without the district the farmer simply chooses
    findDistrict([farm.latitude, farm.longitude]).then(setDistrict, () => setDistrict(null));
  }, [farm.latitude, farm.longitude]);

  useEffect(() => onReady(soilKnown && sourceKnown), [soilKnown, sourceKnown]);

  const found = search?.found ?? [];
  const farAway = (m: number) => (m < 20 ? t('onYourFarm') : m < 1000 ? t('metresAway', { n: Math.round(m / 10) * 10 }) : t('kmAway', { n: (m / 1000).toFixed(1) }));
  const nameOf = (w: NearbyWater) => w.name || t(w.kind);
  const onMap = useMemo(
    () => found.map((w, i): Landmark => ({ id: -1 - i, farm_id: farm.id, kind: w.kind, label: nameOf(w), latitude: w.at[0], longitude: w.at[1], photo_url: null, notes: '' })),
    [search, lang]
  );
  const view = useMemo(() => [...border, ...found.map((w) => w.at)], [search, border]);

  const reply = (i: number, yes: boolean) => {
    const next = { ...replies, [i]: yes };
    setReplies(next);
    onWater(found.filter((_, k) => next[k]));
  };

  const canal = found.findIndex((w) => w.kind === 'canal' && w.metres <= CANAL_USED_M);
  const pond = found.findIndex((w) => w.kind !== 'canal' && w.kind !== 'river' && w.metres < 20);
  const nearby: [WaterSource, string] | null =
    canal >= 0 && replies[canal] !== false ? ['canal', t('becauseCanal')] : pond >= 0 && replies[pond] !== false ? ['farm_pond', t('becausePond')] : null;
  const inDistrict = (share: number, text: StringKey) => t(text, { district: district!.name[lang], n: share });
  const [sourceGuess, sourceReason] =
    nearby ?? (district?.water ? [district.water[0], inDistrict(district.water[1], 'becauseWater')] as const : [null, '']);
  const [soilGuess, soilReason] = district?.soil ? [district.soil[0], inDistrict(district.soil[1], 'becauseSoil')] as const : [null, ''];

  return (
    <div className="space-y-4">
      <section className="farm-card space-y-3 p-4">
        <h2 className="text-lg font-bold">{t('waterNear')}</h2>
        <FarmMap center={[farm.latitude, farm.longitude]} fit={view} boundary={border} places={onMap} numbered className="h-[34vh]" />
        {!search && (
          <p role="status" className="flex items-center gap-2 text-base"><LoaderCircle className="h-6 w-6 animate-spin text-farm-primary" /> {t('lookingForWater')}</p>
        )}
        {found.length > 0 && <p className="text-base">{t('isWaterRight')}</p>}
        {found.map((w, i) => (
          <div key={i} className="rounded-2xl bg-farm-bg p-3">
            <div className="flex items-center gap-3">
              <Waves className="h-8 w-8 shrink-0 text-sky-600" />
              <div>
                <div className="text-base font-bold">{i + 1}. {nameOf(w)}</div>
                <div className="text-base text-farm-muted">{farAway(w.metres)}</div>
              </div>
            </div>
            <div className="mt-2 flex gap-2">
              {([[true, 'yes', Check], [false, 'no', X]] as const).map(([yes, text, Icon]) => (
                <button key={text} type="button" aria-pressed={replies[i] === yes} onClick={() => reply(i, yes)} className={`${replies[i] === yes ? 'farm-btn-primary' : 'farm-btn-secondary'} flex-1`}>
                  <Icon className="h-5 w-5" /> {t(text)}
                </button>
              ))}
            </div>
          </div>
        ))}
        {search && !found.length && search.complete && <p className="text-base">{t('noWaterFound')}</p>}
        {search && !search.complete && (
          <div className="rounded-xl bg-amber-100 p-3 text-base">
            {t('waterNotChecked')}
            <button type="button" onClick={() => setRound(round + 1)} className="farm-btn-secondary mt-2 w-full">{t('checkAgain')}</button>
          </div>
        )}
        {search && <p className="text-base text-farm-muted">{t('wellsNotSeen')}</p>}
        <p className="text-xs text-farm-muted">EC JRC/Google, © OpenStreetMap, ICAR-CRIDA</p>
      </section>

      <GuessCard
        question={t('whereWater')}
        guess={sourceGuess}
        reason={sourceReason}
        value={sourceKnown ? (form.water_source as WaterSource) : null}
        options={WATER}
        look={(o) => {
          const Icon = o === 'rainfed' ? CloudRain : o === 'canal' || o === 'farm_pond' ? Waves : Droplets;
          return { mark: <Icon className="h-9 w-9 shrink-0 text-sky-600" /> };
        }}
        onAnswer={(water_source) => { onChange({ ...form, water_source }); setSourceKnown(true); }}
      />
      <GuessCard
        question={t('whichSoil')}
        guess={soilGuess}
        reason={soilReason}
        value={soilKnown ? (form.soil_type as Soil) : null}
        options={SOILS}
        look={(o) => ({ mark: <span className="h-12 w-12 shrink-0 rounded-xl" style={{ background: SOIL_COLOR[o] }} />, hint: t(`${o}_look`) })}
        onAnswer={(soil_type) => { onChange({ ...form, soil_type }); setSoilKnown(true); }}
      />
      <div className="farm-card p-4">
        <Select name={t('waterAmount')} value={form.water_availability} options={AMOUNTS} onChange={(water_availability) => onChange({ ...form, water_availability })} />
      </div>
    </div>
  );
}
