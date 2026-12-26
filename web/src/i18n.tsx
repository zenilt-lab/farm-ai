import React, { createContext, useContext, useMemo, useState } from 'react';
import { STRINGS, type StringKey } from './strings';
import type { AreaUnit, Language, WeightUnit } from './types';

const PER_HECTARE: Record<AreaUnit, number> = { ha: 1, acre: 2.47105, bigha: 6.1776 }; // Gujarat bigha
const KG: Record<WeightUnit, number> = { kg: 1, qtl: 100, ton: 1000 };
const LOCALE: Record<Language, string> = { en: 'en-IN', gu: 'gu-IN-u-nu-latn', hi: 'hi-IN-u-nu-latn' };

/** Today as yyyy-mm-dd on the farmer's own clock (toISOString would give yesterday before 5:30 am in India). */
export function localDay(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 1234567 becomes 12,34,567 */
export function indianNumber(n: number, decimals = 0): string {
  return n.toLocaleString('en-IN', { maximumFractionDigits: decimals });
}

function createHelpers(lang: Language, unit: AreaUnit, weightUnit: WeightUnit) {
  const t = (key: StringKey, values: Record<string, string | number> = {}) =>
    Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), STRINGS[lang][key]);
  return {
    t,
    formatArea: (ha: number) => `${indianNumber((ha || 0) * PER_HECTARE[unit], 2)} ${t(unit)}`,
    money: (rupees: number) => `${rupees < 0 ? '−' : ''}₹${indianNumber(Math.abs(rupees))}`,
    /** Prices and harvests are stored per quintal (100 kg) */
    price: (perQtl: number) =>
      `₹${indianNumber((perQtl / 100) * KG[weightUnit], weightUnit === 'kg' ? 2 : 0)} / ${t(weightUnit)}`,
    weight: (qtl: number, withUnit = true) =>
      indianNumber((qtl * 100) / KG[weightUnit], weightUnit === 'kg' ? 0 : 1) + (withUnit ? ` ${t(weightUnit)}` : ''),
    litres: (l: number) =>
      l >= 1e7
        ? `${indianNumber(l / 1e7, 2)} ${t('crore')} ${t('litres')}`
        : l >= 1e5
        ? `${indianNumber(l / 1e5, 1)} ${t('lakh')} ${t('litres')}`
        : `${indianNumber(l >= 1000 ? Math.round(l / 100) * 100 : l)} ${t('litres')}`,
    day: (iso: string) =>
      iso === localDay()
        ? t('today')
        : iso === localDay(1)
        ? t('tomorrow')
        : new Date(`${iso}T00:00`).toLocaleDateString(LOCALE[lang], { weekday: 'short', day: 'numeric', month: 'short' }),
    /** 1 is January */
    month: (n: number, style: 'long' | 'short' | 'narrow' = 'long') => new Date(2024, n - 1, 15).toLocaleDateString(LOCALE[lang], { month: style }),
    clock: (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }),
  };
}

interface I18nCtxValue extends ReturnType<typeof createHelpers> {
  lang: Language;
  setLang: (l: Language) => void;
  unit: AreaUnit;
  setUnit: (u: AreaUnit) => void;
  weightUnit: WeightUnit;
  setWeightUnit: (u: WeightUnit) => void;
}

const I18nCtx = createContext<I18nCtxValue | null>(null);

function useSaved<T extends string>(key: string, fallback: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => (localStorage.getItem(key) as T) || fallback);
  return [
    value,
    (v) => {
      setValue(v);
      localStorage.setItem(key, v);
    },
  ];
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useSaved<Language>('farmai_lang', 'en');
  const [unit, setUnit] = useSaved<AreaUnit>('farmai_unit', 'bigha');
  const [weightUnit, setWeightUnit] = useSaved<WeightUnit>('farmai_weight', 'qtl');
  const helpers = useMemo(() => createHelpers(lang, unit, weightUnit), [lang, unit, weightUnit]);
  return (
    <I18nCtx.Provider value={{ ...helpers, lang, setLang, unit, setUnit, weightUnit, setWeightUnit }}>
      {children}
    </I18nCtx.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nCtx);
  if (!ctx) throw new Error('useI18n needs I18nProvider');
  return ctx;
}
