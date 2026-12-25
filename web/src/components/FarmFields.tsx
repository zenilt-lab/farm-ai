import React from 'react';
import { Home, KeyRound } from 'lucide-react';
import { useI18n } from '../i18n';
import type { StringKey } from '../strings';
import type { Farm } from '../types';

export const SOILS = ['black_cotton', 'loamy', 'clay_loam', 'sandy_loam', 'alluvial', 'red_soil'] as const;
export const WATER = ['borewell', 'open_well', 'canal', 'farm_pond', 'rainfed'] as const;
export const AMOUNTS = ['low', 'medium', 'high'] as const;

export function farmForm(farm: Farm | null) {
  return {
    ownership: farm?.ownership ?? null,
    rent: farm?.rent_inr ? String(farm.rent_inr) : '',
    soil_type: farm?.soil_type ?? 'black_cotton',
    water_source: farm?.water_source ?? 'borewell',
    water_availability: farm?.water_availability ?? 'medium',
  };
}
export type FarmForm = ReturnType<typeof farmForm>;

export function farmBody({ rent, ownership, ...rest }: FarmForm) {
  return { ...rest, ...(ownership && { ownership, rent_inr: ownership === 'rented' && rent ? Number(rent) : null }) };
}

export function Select<K extends StringKey>({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: string;
  options: readonly K[];
  onChange: (v: K) => void;
}) {
  const { t } = useI18n();
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-farm-muted">{name}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as K)} className="farm-input">
        {options.map((o) => <option key={o} value={o}>{t(o)}</option>)}
      </select>
    </label>
  );
}

interface Props {
  form: FarmForm;
  onChange: (f: FarmForm) => void;
}

export function OwnerFields({ form, onChange }: Props) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      {([['own', Home], ['rented', KeyRound]] as const).map(([value, Icon]) => (
        <button
          key={value}
          type="button"
          aria-pressed={form.ownership === value}
          onClick={() => onChange({ ...form, ownership: value })}
          className={`flex w-full items-center gap-4 rounded-2xl border-2 bg-white p-4 text-left text-lg font-bold ${
            form.ownership === value ? 'border-farm-primary bg-green-50' : 'border-farm-border'
          }`}
        >
          <Icon className="h-8 w-8 text-farm-primary" /> {t(value)}
        </button>
      ))}
      {form.ownership === 'rented' && (
        <label className="block">
          <span className="mb-1 block text-base font-semibold">{t('rentAmount')}</span>
          <input type="number" inputMode="numeric" min={0} value={form.rent} onChange={(e) => onChange({ ...form, rent: e.target.value })} className="farm-input" />
          <span className="mt-1 block text-base text-farm-muted">{t('rentHint')}</span>
        </label>
      )}
    </div>
  );
}

export function SoilWaterFields({ form, onChange }: Props) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <Select name={t('soilType')} value={form.soil_type} options={SOILS} onChange={(soil_type) => onChange({ ...form, soil_type })} />
      <Select name={t('waterFrom')} value={form.water_source} options={WATER} onChange={(water_source) => onChange({ ...form, water_source })} />
      <Select name={t('waterAmount')} value={form.water_availability} options={AMOUNTS} onChange={(water_availability) => onChange({ ...form, water_availability })} />
    </div>
  );
}

export function FarmFields(props: Props) {
  return (
    <>
      <OwnerFields {...props} />
      <SoilWaterFields {...props} />
    </>
  );
}
