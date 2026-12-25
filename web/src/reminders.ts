import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import { localDay } from './i18n';
import { STRINGS } from './strings';
import type { EnvSnapshot, Farm, Language, SeasonPlan } from './types';
import { isHot, isRainy } from './weather';

const DAYS_AHEAD = 7;
const at = (day: string, hour: number) => new Date(`${day}T${String(hour).padStart(2, '0')}:00`);

/** Which phone notifications to show, even while the app is closed: work at 7 am, weather at 6 pm the day before. */
export function buildReminders(farms: Farm[], plans: Record<number, SeasonPlan[]>, lang: Language): LocalNotificationSchema[] {
  const text = STRINGS[lang];
  const list: { title: string; body: string; when: Date }[] = [];
  for (const farm of farms) {
    const name = farms.length > 1 ? ` (${farm.name})` : '';
    for (let i = 0; i < DAYS_AHEAD; i++) {
      const jobs = (plans[farm.id] ?? []).flatMap((p) => p.tasks).filter((t) => t.status === 'pending' && t.due_date === localDay(i));
      if (jobs.length) {
        list.push({ title: text.reminderTitle + name, body: jobs.map((t) => t.title_i18n[lang] || t.title).join(', '), when: at(localDay(i), 7) });
      }
    }
    const env = farm.env_snapshot as Partial<EnvSnapshot>;
    if (env.data_label !== 'LIVE') continue;
    for (let i = 1; i <= 4; i++) {
      const day = env.forecast_5d?.find((d) => d.date === localDay(i));
      if (day && (isRainy(day) || isHot(day))) {
        list.push({ title: text.weather + name, body: isRainy(day) ? text.rainTomorrow : text.heatTomorrow, when: at(localDay(i - 1), 18) });
      }
    }
  }
  return list
    .filter((r) => r.when.getTime() > Date.now())
    .map(({ title, body, when }, i) => ({ id: i + 1, title, body, schedule: { at: when, allowWhileIdle: true } }));
}

/** Replaces every waiting reminder with a fresh set. Does nothing in a browser. */
export async function scheduleReminders(farms: Farm[], plans: Record<number, SeasonPlan[]>, lang: Language) {
  if (!Capacitor.isNativePlatform()) return;
  const notifications = buildReminders(farms, plans, lang);
  let { display } = await LocalNotifications.checkPermissions();
  if (display.startsWith('prompt') && notifications.length) ({ display } = await LocalNotifications.requestPermissions());
  if (display !== 'granted') return;
  const waiting = await LocalNotifications.getPending();
  if (waiting.notifications.length) await LocalNotifications.cancel({ notifications: waiting.notifications.map(({ id }) => ({ id })) });
  if (notifications.length) await LocalNotifications.schedule({ notifications });
}
