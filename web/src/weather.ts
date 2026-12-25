import { Capacitor } from '@capacitor/core';
import { BackgroundRunner } from '@capacitor/background-runner';
import { api } from './api';
import type { Watch } from './background';
import { dangerText, findDangers, goodDays, overText, rainLikely, whatChanged, worthANotice, type CropInField, type Danger } from './dangers';
import { getForecast, toDays } from './forecast';
import { localDay } from './i18n';
import { isHarvested } from './stages';
import type { DayPart, EnvForecastDay, EnvSnapshot, Farm, Language, SeasonPlan } from './types';

/** Each farm's weather is checked four times a day */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const TOO_OLD_MS = 48 * 60 * 60 * 1000; // an older forecast must not promise that there is no danger
const LONG_AGO = '2000-01-01'; // the list of alerts keeps the date, because "tomorrow" would soon be wrong
const USUAL_DAYS = 120; // plans saved before the crop's length was stored
const HOT_DAY_C = 36;

export function needsFreshForecast(env: Partial<EnvSnapshot> | null): boolean {
  if (!env?.fetched_at || env.data_label !== 'LIVE' || !env.day_parts || env.forecast_5d?.[0]?.rain_by_model === undefined) return true;
  return Date.now() - new Date(env.fetched_at).getTime() > CHECK_EVERY_MS;
}

export const isRainy = (d: EnvForecastDay) => rainLikely(d);
export const isHot = (d: EnvForecastDay) => (d.temp_max_c ?? 0) >= HOT_DAY_C;

/** The current six hours and the three blocks after it */
export function nextFourParts(env: Partial<EnvSnapshot>, today: string): DayPart[] {
  const parts = env.day_parts ?? [];
  const start = parts.findIndex((p) => p.date === today);
  return start < 0 ? [] : parts.slice(start + Math.floor(new Date().getHours() / 6)).slice(0, 4);
}

/**
 * Fetches the forecast from the phone and saves it to the farm. The server cannot do this reliably:
 * free hosts share one internet address, which Open-Meteo rate-limits.
 */
export async function refreshForecast(farm: Farm, plans: SeasonPlan[], lang: Language): Promise<EnvSnapshot> {
  const get = (url: string) =>
    fetch(url).catch(async () => {
      await new Promise((resolve) => setTimeout(resolve, 3000)); // short failures are common on weak signal
      return fetch(url);
    });
  const raw = await getForecast(farm.latitude, farm.longitude, get);
  const today = localDay();
  const days = toDays(raw);
  const before = (dangersOf(farm, plans) ?? []).filter(worthANotice);
  const now = findDangers(days, cropsInField(plans), today);
  const { news, over } = whatChanged(before, now, days[days.length - 1].date, today);
  const words = (list: { title: string; body: string }[]) => list.slice(0, 12).map(({ title, body }) => ({ title, message: body }));
  const alerts = words([...news.map((d) => dangerText(d, lang, LONG_AGO)), ...over.map((d) => overText(d, lang, LONG_AGO))]);
  const dangers = words(now.map((d) => dangerText(d, lang, LONG_AGO))); // the voice helper answers from these
  return api.post<EnvSnapshot>(`/farms/${farm.id}/environment?lang=${lang}`, { ...raw, alerts, dangers, good_days: goodDays(days, today) });
}

export const cropsInField = (plans: SeasonPlan[]): CropInField[] =>
  plans.filter((p) => !isHarvested(p)).map((p) => ({ crop_id: p.crop_id, sowing_date: p.sowing_date, duration_days: p.quantities_summary.duration_days ?? USUAL_DAYS }));

/** Empty when there is no danger, null when the forecast is a sample or too old to say so */
export function dangersOf(farm: Farm, plans: SeasonPlan[]): Danger[] | null {
  const env = farm.env_snapshot as Partial<EnvSnapshot>;
  if (env.data_label !== 'LIVE' || !env.fetched_at || Date.now() - Date.parse(env.fetched_at) > TOO_OLD_MS) return null;
  return findDangers(env.forecast_5d ?? [], cropsInField(plans), localDay());
}

/** Tells the background check which farms to watch and what the farmer has already seen. */
export async function watchWeather(farms: Farm[], plans: Record<number, SeasonPlan[]>, lang: Language) {
  if (!Capacitor.isNativePlatform()) return;
  const details: Watch = {
    lang,
    farms: farms.map((f) => ({
      id: f.id,
      name: f.name,
      lat: f.latitude,
      lng: f.longitude,
      crops: cropsInField(plans[f.id] ?? []),
      told: (dangersOf(f, plans[f.id] ?? []) ?? []).filter(worthANotice).map(({ kind, from, to, likely }) => ({ kind, from, to, likely })),
    })),
  };
  await BackgroundRunner.dispatchEvent({ label: 'com.farmai.app.weather', event: 'saveWatch', details: { ...details } });
}
