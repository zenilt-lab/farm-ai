import { api } from './api';
import type { DayPart, EnvForecastDay, EnvSnapshot, Farm, Language } from './types';

/** Each farm's weather is checked four times a day */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const HEAVY_RAIN_MM = 8;
const HOT_DAY_C = 36;

export function needsFreshForecast(env: Partial<EnvSnapshot> | null): boolean {
  if (!env?.fetched_at || env.data_label !== 'LIVE' || !env.day_parts) return true;
  return Date.now() - new Date(env.fetched_at).getTime() > CHECK_EVERY_MS;
}

export const isRainy = (d: EnvForecastDay) => d.rain_mm >= HEAVY_RAIN_MM;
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
export async function refreshForecast(farm: Farm, lang: Language): Promise<EnvSnapshot> {
  const params = new URLSearchParams({
    latitude: farm.latitude.toFixed(5),
    longitude: farm.longitude.toFixed(5),
    current: 'temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration',
    hourly: 'temperature_2m,precipitation,precipitation_probability',
    forecast_days: '5',
    timezone: 'auto',
  });
  const ask = () => fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
  const res = await ask().catch(async () => {
    await new Promise((resolve) => setTimeout(resolve, 3000)); // short failures are common on weak signal
    return ask();
  });
  if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
  return api.post<EnvSnapshot>(`/farms/${farm.id}/environment?lang=${lang}`, await res.json());
}
