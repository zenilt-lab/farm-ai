import { api } from './api';
import type { EnvSnapshot, Farm } from './types';

const MAX_AGE_MS = 3 * 60 * 60 * 1000;

export function needsFreshForecast(env: EnvSnapshot | null): boolean {
  return !env || env.data_label !== 'LIVE' || Date.now() - new Date(env.fetched_at).getTime() > MAX_AGE_MS;
}

/**
 * Fetches the forecast from the phone and saves it to the farm. The server cannot do this reliably:
 * free hosts share one internet address, which Open-Meteo rate-limits.
 */
export async function refreshForecast(farmId: number): Promise<EnvSnapshot> {
  const farm = await api.get<Farm>(`/farms/${farmId}`);
  const params = new URLSearchParams({
    latitude: farm.latitude.toFixed(5),
    longitude: farm.longitude.toFixed(5),
    current: 'temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration',
    forecast_days: '5',
    timezone: 'auto',
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`).catch(() => null);
  if (!res?.ok) throw new Error('Live weather is not available right now. Please try again later.');
  return api.post<EnvSnapshot>(`/farms/${farmId}/environment`, await res.json());
}
