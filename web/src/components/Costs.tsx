import React, { useState } from 'react';
import { Pencil, Truck } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import type { StringKey } from '../strings';
import type { MandiRow } from '../types';

export const COST_NAMES: Record<string, StringKey> = {
  land_prep: 'land_prep', seed: 'seed', fertilizer: 'fertilizer', irrigation: 'irrigation',
  labour_and_harvest: 'labour_and_harvest', organic_protection: 'organic_protection', nursery: 'nursery', rent: 'rent',
};

function NumberField({ label, value, unit, hint, onChange }: { label: string; value: string; unit: string; hint?: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-base font-semibold">{label}</span>
      <span className="flex items-center gap-2">
        <input type="number" inputMode="decimal" min={0} step="any" value={value} placeholder={hint} onChange={(e) => onChange(e.target.value)} className="farm-input min-w-0 flex-1" />
        <span className="w-16 shrink-0 text-base text-farm-muted">{unit}</span>
      </span>
    </label>
  );
}

function useSave(farmId: number, onSaved: () => void) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const save = async (body: object) => {
    setBusy(true);
    setFailed(false);
    try {
      await api.put(`/farms/${farmId}/costs`, body);
      onSaved();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return { busy, failed, save };
}

/** Asks what one trip to this market really costs */
export function TransportForm({ farmId, market, onSaved, onCancel }: { farmId: number; market: MandiRow; onSaved: () => void; onCancel?: () => void }) {
  const { t, price } = useI18n();
  const [trip, setTrip] = useState(market.own_trip ? String(market.own_trip.trip_inr) : '');
  const [load, setLoad] = useState(market.own_trip ? String(market.own_trip.load_qtl) : '');
  const { busy, failed, save } = useSave(farmId, onSaved);
  const ready = trip !== '' && Number(trip) >= 0 && Number(load) > 0;
  return (
    <form
      className="space-y-3 rounded-2xl border-2 border-amber-400 bg-amber-50 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save({
          transport: { mandi_name: market.mandi_name, district: market.district, distance_km: market.distance_km, trip_inr: Number(trip), load_qtl: Number(load) },
        });
      }}
    >
      <h3 className="flex items-center gap-2 text-lg font-extrabold"><Truck className="h-6 w-6 text-amber-800" /> {t('transportAsk', { name: market.mandi_name })}</h3>
      <NumberField label={t('tripCost')} value={trip} unit="₹" onChange={setTrip} />
      <NumberField label={t('tripLoad')} value={load} unit={t('qtl')} onChange={setLoad} />
      <p className="text-sm text-farm-muted">{t('qtlHint')}</p>
      {ready && <p className="text-base font-bold">{t('transport')}: {price(Number(trip) / Number(load))}</p>}
      {failed && <p className="text-base text-red-700">{t('tryAgain')}</p>}
      <div className="flex gap-2">
        {onCancel && <button type="button" onClick={onCancel} className="farm-btn-secondary flex-1">{t('cancel')}</button>}
        <button type="submit" disabled={busy || !ready} className="farm-btn-primary flex-1">{t(busy ? 'saving' : 'save')}</button>
      </div>
    </form>
  );
}

/** Where the money goes. Every number can be replaced by what the farmer really pays. */
export function CropCosts({
  farmId,
  cropId,
  areaHa,
  parts,
  own,
  harvestQtl,
  ownYield,
  onSaved,
}: {
  farmId: number;
  cropId: string;
  areaHa: number;
  parts: Record<string, number>;
  /** The parts the farmer already told */
  own: string[];
  harvestQtl: number;
  ownYield: boolean;
  onSaved: () => void;
}) {
  const { t, money } = useI18n();
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [harvest, setHarvest] = useState('');
  const { busy, failed, save } = useSave(farmId, () => {
    setForm(null);
    onSaved();
  });
  const names = Object.keys(parts).filter((k) => k !== 'rent'); // the rent is asked with the farm

  if (!form) {
    return (
      <div className="space-y-1 text-base">
        {Object.entries(parts).map(([name, amount]) => (
          <div key={name} className="flex justify-between gap-2 py-0.5">
            <span>{t(COST_NAMES[name] ?? 'other')}</span>
            <span>
              {money(amount)} <span className="text-sm text-farm-muted">({t(own.includes(name) || name === 'rent' ? 'yourNumber' : 'usualNumber')})</span>
            </span>
          </div>
        ))}
        <button
          type="button"
          onClick={() => {
            setForm(Object.fromEntries(names.map((k) => [k, own.includes(k) ? String(parts[k]) : ''])));
            setHarvest(ownYield ? String(harvestQtl) : '');
          }}
          className="farm-btn-secondary mt-2 w-full"
        >
          <Pencil className="h-5 w-5" /> {t('myCosts')}
        </button>
      </div>
    );
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save({
          crop: {
            crop_id: cropId,
            area_ha: areaHa,
            parts: Object.fromEntries(names.map((k) => [k, form[k] === '' ? null : Number(form[k])])),
            harvest_qtl: Number(harvest) > 0 ? Number(harvest) : null,
          },
        });
      }}
    >
      <p className="text-base text-farm-muted">{t('myCostsHint')}</p>
      {names.map((k) => (
        <NumberField key={k} label={t(COST_NAMES[k] ?? 'other')} value={form[k]} unit="₹" hint={own.includes(k) ? '' : String(parts[k])} onChange={(v) => setForm({ ...form, [k]: v })} />
      ))}
      <NumberField label={t('lastHarvest')} value={harvest} unit={t('qtl')} hint={ownYield ? '' : String(harvestQtl)} onChange={setHarvest} />
      {failed && <p className="text-base text-red-700">{t('tryAgain')}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={() => setForm(null)} className="farm-btn-secondary flex-1">{t('cancel')}</button>
        <button type="submit" disabled={busy} className="farm-btn-primary flex-1">{t(busy ? 'saving' : 'save')}</button>
      </div>
    </form>
  );
}
