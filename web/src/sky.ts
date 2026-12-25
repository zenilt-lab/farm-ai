import { useEffect, useState } from 'react';
import { cacheLoad, cacheSave } from './api';
import { rainPossible } from './dangers';
import type { WorldSky } from './farm3d/world';
import type { DayPart, EnvForecastDay, Farm } from './types';
import { isHot, isRainy } from './weather';

const FRESH_MS = 30 * 60_000; // the sky over the picture; warnings still come from the check every six hours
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
    return () => {
      here = false;
      clearInterval(timer);
    };
  }, [key, wanted]);
  return sky;
}

export const skyWord = (sky: LiveSky) =>
  sky.code >= STORM_FROM ? 'skyStorm' : sky.rain > 0 || sky.code >= RAIN_FROM ? 'skyRain' : sky.code >= FOG ? 'skyFog' : sky.cloud > 50 ? 'skyCloudy' : 'skyClear';

export function skyNow(hour: number, live: LiveSky | null, part: DayPart | null | undefined, windKmh: number): WorldSky {
  if (live) {
    const word = skyWord(live);
    return {
      hour,
      rain: word === 'skyRain' || word === 'skyStorm' ? (live.rain >= HEAVY_MM_HOUR ? 2 : 1) : 0,
      cloud: word === 'skyFog' ? 1 : live.cloud / 100,
      windKmh: live.wind,
      storm: word === 'skyStorm',
      hot: live.temp >= HOT_C,
    };
  }
  const wet = part?.rain_mm ?? 0;
  return { hour, rain: wet >= 8 ? 2 : wet >= 1 ? 1 : 0, cloud: 0.3, windKmh, storm: false, hot: (part?.temp_c ?? 0) >= HOT_C };
}

/** How the day will look, around noon */
export function skyOn(d: EnvForecastDay): WorldSky {
  return {
    hour: 11,
    rain: isRainy(d) ? (d.rain_mm >= HEAVY_MM_DAY ? 2 : 1) : 0,
    cloud: isRainy(d) ? 1 : rainPossible(d) ? 0.7 : 0.25,
    windKmh: (d.gust_kmh ?? 12) * 0.6,
    storm: !!d.storm,
    hot: isHot(d),
  };
}
