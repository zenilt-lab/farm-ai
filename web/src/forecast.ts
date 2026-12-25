/** Gets the forecast from Open-Meteo. Also used by the background check, so it needs nothing but a fetch function. */
import type { DayWeather } from './dangers';

const URL_BASE = 'https://api.open-meteo.com/v1/forecast';
// The European, American and German weather services. Each works out the weather on its own.
const MODELS = ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless'];
const MORNING = [6, 7, 8, 9, 10]; // when farmers spray
const THUNDER_CODE = 95;

export interface RawForecast {
  elevation?: number;
  current: Record<string, unknown>;
  hourly: Record<string, any[]>;
  daily: Record<string, any[]>;
}

type Fetcher = (url: string) => Promise<{ json: () => Promise<any> }>;

const address = (lat: number, lng: number, more: Record<string, string>) =>
  `${URL_BASE}?` +
  Object.entries({ latitude: lat.toFixed(5), longitude: lng.toFixed(5), forecast_days: '5', timezone: 'auto', ...more })
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');

/** The usual forecast, with the rain of three separate forecasts added to each day. */
export async function getForecast(lat: number, lng: number, get: Fetcher): Promise<RawForecast> {
  const main = async (): Promise<RawForecast> => {
    const res = await get(
      address(lat, lng, {
        current: 'temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m',
        daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration,wind_gusts_10m_max,weather_code',
        hourly: 'temperature_2m,precipitation,precipitation_probability,wind_speed_10m',
      })
    );
    const data = await res.json();
    if (!data?.daily?.time) throw new Error('No forecast');
    return data;
  };
  const three = async (): Promise<Record<string, any[]> | null> => {
    try {
      return (await (await get(address(lat, lng, { daily: 'precipitation_sum', models: MODELS.join(',') }))).json()).daily ?? null;
    } catch {
      return null; // the usual forecast alone is still useful
    }
  };
  const [data, models] = await Promise.all([main(), three()]);
  data.daily.rain_by_model = data.daily.time.map((day: string) => {
    const at = models?.time?.indexOf(day) ?? -1;
    const rain = at < 0 ? [] : MODELS.map((m) => models![`precipitation_sum_${m}`]?.[at]).filter((x) => typeof x === 'number');
    return rain.length === MODELS.length ? rain : null; // "two of three" means nothing with fewer
  });
  data.daily.morning_wind = data.daily.time.map((day: string) => {
    const wind = (data.hourly?.time ?? []).flatMap((time: string, i: number) =>
      time.startsWith(day) && MORNING.includes(Number(time.slice(11, 13))) ? [data.hourly.wind_speed_10m?.[i] ?? 0] : []
    );
    return wind.length ? Math.max(...wind) : null;
  });
  return data;
}

export function toDays({ daily }: RawForecast): DayWeather[] {
  return daily.time.map((date: string, i: number) => ({
    date,
    temp_max_c: daily.temperature_2m_max?.[i] ?? null,
    temp_min_c: daily.temperature_2m_min?.[i] ?? null,
    rain_mm: daily.precipitation_sum?.[i] ?? 0,
    rain_by_model: daily.rain_by_model?.[i] ?? null,
    gust_kmh: daily.wind_gusts_10m_max?.[i] ?? null,
    morning_wind_kmh: daily.morning_wind?.[i] ?? null,
    storm: (daily.weather_code?.[i] ?? 0) >= THUNDER_CODE,
  }));
}
