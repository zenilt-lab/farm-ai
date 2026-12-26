import { useEffect, useState } from 'react';
import { cacheLoad, cacheSave } from './api';
import { rainPossible } from './dangers';
import type { WorldSky } from './farm3d/world';
import type { DayPart, EnvForecastDay, Farm } from './types';
import { sunAt, type SunPlace } from './sun';
import { isHot, isRainy } from './weather';

const FRESH_MS = 15 * 60_000; // the service has new weather every 15 minutes; warnings still come from the check every six hours
const HOT_C = 36;
const HEAVY_MM_HOUR = 2.5;
const HEAVY_MM_DAY = 20;
const FOG = 45;
const RAIN_FROM = 51;
const STORM_FROM = 95;

/** The weather over the farm right now, from Open-Meteo */
export interface LiveSky {
  at: number;
  temp: number;
  rain: number;
  code: number;
  /** Percent */
  cloud: number;
  wind: number;
}

async function getLiveSky(farm: Farm): Promise<LiveSky> {
  const fields = 'temperature_2m,precipitation,weather_code,cloud_cover,wind_speed_10m';
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${farm.latitude.toFixed(4)}&longitude=${farm.longitude.toFixed(4)}&current=${fields}`);
  const now = (await res.json()).current;
  if (typeof now?.temperature_2m !== 'number') throw new Error('No live weather');
  return { at: Date.now(), temp: now.temperature_2m, rain: now.precipitation ?? 0, code: now.weather_code ?? 0, cloud: now.cloud_cover ?? 0, wind: now.wind_speed_10m ?? 0 };
}

const fresh = (sky: LiveSky | null) => (sky && Date.now() - sky.at < FRESH_MS ? sky : null);

/** Null without internet: then the saved forecast decides the sky. */
export function useLiveSky(farm: Farm, wanted: boolean): LiveSky | null {
  const key = `sky_${farm.id}`;
  const [sky, setSky] = useState(() => fresh(cacheLoad<LiveSky>(key)));
  useEffect(() => {
    if (!wanted) return;
    let here = true;
    const check = () => {
      const saved = fresh(cacheLoad<LiveSky>(key));
      setSky(saved);
      if (saved || document.hidden) return;
      getLiveSky(farm)
        .then((now) => {
          cacheSave(key, now);
          if (here) setSky(now);
        })
        .catch(() => undefined);
    };
    check();
    const timer = setInterval(check, 5 * 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      here = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [key, wanted]);
  return sky;
}

export const skyWord = (sky: LiveSky) =>
  sky.code >= STORM_FROM ? 'skyStorm' : sky.rain > 0 || sky.code >= RAIN_FROM ? 'skyRain' : sky.code >= FOG ? 'skyFog' : sky.cloud > 50 ? 'skyCloudy' : 'skyClear';

export function skyNow(sun: SunPlace, live: LiveSky | null, part: DayPart | null | undefined, windKmh: number): WorldSky {
  if (live) {
    const word = skyWord(live);
    return {
      sun,
      rain: word === 'skyRain' || word === 'skyStorm' ? (live.rain >= HEAVY_MM_HOUR ? 2 : 1) : 0,
      cloud: word === 'skyFog' ? 1 : live.cloud / 100,
      windKmh: live.wind,
      storm: word === 'skyStorm',
      fog: word === 'skyFog',
      hot: live.temp >= HOT_C,
    };
  }
  const wet = part?.rain_mm ?? 0;
  return { sun, rain: wet >= 8 ? 2 : wet >= 1 ? 1 : 0, cloud: 0.3, windKmh, storm: false, fog: false, hot: (part?.temp_c ?? 0) >= HOT_C };
}

/** How the day will look, around noon */
export function skyOn(d: EnvForecastDay, farm: Farm): WorldSky {
  return {
    sun: sunAt(Date.parse(`${d.date}T11:00:00+05:30`), [farm.latitude, farm.longitude]),
    rain: isRainy(d) ? (d.rain_mm >= HEAVY_MM_DAY ? 2 : 1) : 0,
    cloud: isRainy(d) ? 1 : rainPossible(d) ? 0.7 : 0.25,
    windKmh: (d.gust_kmh ?? 12) * 0.6,
    storm: !!d.storm,
    fog: false,
    hot: isHot(d),
  };
}

/** Top and bottom colour of a clear sky, by how high the sun is */
const CLEAR: [height: number, top: string, low: string][] = [
  [-14, '#0B1533', '#26376B'],
  [-6, '#22316B', '#8A6BA6'],
  [-1, '#4C6DB5', '#FF9E6B'],
  [5, '#5E9FE0', '#FFD49A'],
  [16, '#38A5F0', '#D5F0FF'],
];
const blend = (a: string, b: string, k: number) =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')}`;

export function skyColors({ sun, rain, cloud, fog }: Pick<WorldSky, 'sun' | 'rain' | 'cloud' | 'fog'>): [string, string] {
  const next = CLEAR.findIndex(([h]) => sun.height < h);
  const [from, to] = next < 0 ? [CLEAR[CLEAR.length - 1], CLEAR[CLEAR.length - 1]] : [CLEAR[Math.max(0, next - 1)], CLEAR[next]];
  const k = to[0] === from[0] ? 0 : (sun.height - from[0]) / (to[0] - from[0]);
  const light = Math.min(1, Math.max(0, (sun.height + 8) / 16));
  const grey = [blend('#141C30', '#64748B', light), blend('#2B3650', '#C3CDD8', light)];
  const covered = rain || fog ? 0.92 : Math.max(0, cloud - 0.4) * 0.9;
  return [blend(blend(from[1], to[1], k), grey[0], covered), blend(blend(from[2], to[2], k), grey[1], covered)];
}
