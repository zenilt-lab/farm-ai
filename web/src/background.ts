/**
 * Checks the weather while the app is closed. Android runs it about every 6 hours (see capacitor.config.ts).
 * It is built into one file of its own and has no browser: only fetch, a small store and notifications.
 */
import { addDays, dangerText, findDangers, overText, whatChanged, type CropInField, type Lang, type Told } from './dangers';
import { getForecast, toDays } from './forecast';

export interface WatchedFarm {
  id: number;
  name: string;
  lat: number;
  lng: number;
  crops: CropInField[];
  /** What the farmer has already seen in the app */
  told: Told[];
}
export interface Watch {
  lang: Lang;
  farms: WatchedFarm[];
}

declare const CapacitorKV: { get(key: string): { value: string } | string | null | undefined; set(key: string, value: string): void };
declare const CapacitorNotifications: { schedule(list: { id: number; title: string; body: string; autoCancel: boolean; scheduleAt?: string }[]): void };
type Handler = (resolve: (value?: unknown) => void, reject: (reason: unknown) => void, args: any) => void;
declare function addEventListener(event: string, handler: Handler): void;

const KEY = 'watch';
const FIRST_ID = 9000; // the app's own reminders use the numbers from 1
const MOST_NOTICES = 4;
const INDIA_MS = 5.5 * 60 * 60 * 1000;

/** Nobody is woken at night: the notice waits until 7 in the morning. */
export function noticeTime(nowMs: number): string | undefined {
  const india = new Date(nowMs + INDIA_MS).toISOString();
  const hour = Number(india.slice(11, 13));
  if (hour >= 6 && hour < 21) return undefined;
  const day = hour >= 21 ? addDays(india.slice(0, 10), 1) : india.slice(0, 10);
  return `${day}T07:00:00.000Z`; // version 2.0.0 of the plugin reads this as the phone's own time, in spite of the Z
}

addEventListener('saveWatch', (resolve, reject, args) => {
  try {
    CapacitorKV.set(KEY, JSON.stringify(args));
    resolve();
  } catch (e) {
    reject(e);
  }
});

addEventListener('checkWeather', async (resolve, reject) => {
  try {
    const found = CapacitorKV.get(KEY);
    const saved = typeof found === 'string' ? found : found?.value;
    if (!saved) return resolve();
    const watch: Watch = JSON.parse(saved);
    const now = Date.now();
    const today = new Date(now + INDIA_MS).toISOString().slice(0, 10);
    const notices: { title: string; body: string }[] = [];
    for (const farm of watch.farms) {
      try {
        const days = toDays(await getForecast(farm.lat, farm.lng, (url) => fetch(url)));
        const change = whatChanged(farm.told, findDangers(days, farm.crops, today), days[days.length - 1].date, today);
        farm.told = change.told;
        const name = watch.farms.length > 1 ? ` (${farm.name})` : '';
        for (const { title, body } of [
          ...change.news.map((d) => dangerText(d, watch.lang, today)),
          ...change.over.map((d) => overText(d, watch.lang, today)),
        ]) {
          notices.push({ title: title + name, body });
        }
      } catch {
        // no signal: the next check tries again
      }
    }
    if (notices.length) {
      const scheduleAt = noticeTime(now);
      const first = FIRST_ID + (Math.floor(now / 1000) % 100_000) * 10; // a new notice must not replace an older one
      CapacitorNotifications.schedule(
        notices.slice(0, MOST_NOTICES).map((n, i) => ({ id: first + i, ...n, autoCancel: true, ...(scheduleAt && { scheduleAt }) }))
      );
    }
    CapacitorKV.set(KEY, JSON.stringify(watch));
    resolve();
  } catch (e) {
    reject(e);
  }
});
