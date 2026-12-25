/**
 * What the coming weather can do to the crops of a farm.
 *
 * The app and the background check (background.ts) both use this file. The background check runs in a very small
 * JavaScript engine, so nothing here may use the browser, Intl or other parts of the app.
 */
export type Lang = 'en' | 'gu' | 'hi';

export interface DayWeather {
  date: string;
  temp_max_c: number | null;
  temp_min_c: number | null;
  rain_mm: number;
  /** Rain from three separate forecasts. Empty when they could not be reached. */
  rain_by_model?: number[] | null;
  gust_kmh?: number | null;
  morning_wind_kmh?: number | null;
  storm?: boolean;
}

export interface CropInField {
  crop_id: string;
  sowing_date: string;
  duration_days: number;
}

export type DangerKind = 'storm' | 'harvestRain' | 'heavyRain' | 'cold' | 'wind' | 'heat' | 'rain';

export interface Danger {
  kind: DangerKind;
  from: string;
  to: string;
  /** For rain: true when at least two of the three forecasts agree */
  likely: boolean;
  /** Rain in mm, temperature in °C or wind in km/h, on the worst day */
  amount: number;
  crops: string[];
}

const RAIN_MM = 8; // spoils spraying, and is as good as a light watering
const HEAVY_RAIN_MM = 30; // water can stand in the field
const WET_MM = 2.5; // a rainy day for the India Meteorological Department
const FROST_C = 4;
const HOT_C = 36;
const HOT_FOR_CROP: Record<string, number> = { wheat: 34, tomato: 33, groundnut: 38, cotton: 39 }; // as in the crop rules
const STRONG_GUST_KMH = 50;
const SPRAY_WIND_KMH = 15;
const RIPE_BEFORE_DAYS = 10;
const CUT_CROP_DAYS = 14; // the cut crop still lies in the field or the yard

const DAY_MS = 86_400_000;
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);

const forecastsWith = (d: DayWeather, mm: number) => (d.rain_by_model ?? []).filter((x) => x >= mm).length;
/** Two of three forecasts agree. In a year of Gujarat weather this gave half the false alarms of trusting any one. */
export const rainLikely = (d: DayWeather, mm = RAIN_MM) => (d.rain_by_model?.length ? forecastsWith(d, mm) >= 2 : d.rain_mm >= mm);
/** At least one forecast sees it. This misses the fewest rainy days. */
export const rainPossible = (d: DayWeather, mm = RAIN_MM) => d.rain_mm >= mm || forecastsWith(d, mm) >= 1;

function rainAmount(d: DayWeather, mm: number): number {
  const all = [...(d.rain_by_model ?? []), d.rain_mm].filter((x) => x >= mm).sort((a, b) => a - b);
  return all.length ? all[Math.floor((all.length - 1) / 2)] : d.rain_mm;
}

function cropsOn(day: string, crops: CropInField[]) {
  const age = (c: CropInField) => Math.round((Date.parse(day) - Date.parse(c.sowing_date)) / DAY_MS);
  const names = (list: CropInField[]) => [...new Set(list.map((c) => c.crop_id))];
  return {
    growing: names(crops.filter((c) => age(c) >= 0 && age(c) <= c.duration_days)),
    ripe: names(crops.filter((c) => age(c) >= c.duration_days - RIPE_BEFORE_DAYS && age(c) <= c.duration_days + CUT_CROP_DAYS)),
  };
}

const ORDER: DangerKind[] = ['storm', 'harvestRain', 'heavyRain', 'cold', 'wind', 'heat', 'rain'];

/** Every danger from today on, the worst kind first. Days in a row become one danger. */
export function findDangers(days: DayWeather[], crops: CropInField[], today: string): Danger[] {
  const found: Danger[] = [];
  const add = (kind: DangerKind, date: string, likely: boolean, amount: number, names: string[] = []) => {
    const last = found.find((d) => d.kind === kind && d.to === addDays(date, -1));
    if (!last) return void found.push({ kind, from: date, to: date, likely, amount, crops: names });
    last.to = date;
    last.likely ||= likely;
    last.amount = kind === 'cold' ? Math.min(last.amount, amount) : Math.max(last.amount, amount);
    last.crops = [...new Set([...last.crops, ...names])];
  };
  for (const d of days) {
    if (d.date < today) continue;
    const { growing, ripe } = cropsOn(d.date, crops);
    if (d.storm && d.date <= addDays(today, 1)) add('storm', d.date, false, 0);
    if (ripe.length && (rainLikely(d, WET_MM) || rainPossible(d))) add('harvestRain', d.date, rainLikely(d, WET_MM), rainAmount(d, WET_MM), ripe);
    if (rainPossible(d, HEAVY_RAIN_MM)) add('heavyRain', d.date, rainLikely(d, HEAVY_RAIN_MM), rainAmount(d, HEAVY_RAIN_MM));
    else if (rainPossible(d) && !ripe.length) add('rain', d.date, rainLikely(d), rainAmount(d, RAIN_MM));
    if (d.temp_min_c != null && d.temp_min_c <= FROST_C) add('cold', d.date, true, d.temp_min_c);
    if ((d.gust_kmh ?? 0) >= STRONG_GUST_KMH) add('wind', d.date, true, d.gust_kmh!);
    const limits = growing.map((c) => HOT_FOR_CROP[c] ?? HOT_C);
    if ((d.temp_max_c ?? 0) >= (limits.length ? Math.min(...limits) : HOT_C)) add('heat', d.date, true, d.temp_max_c!);
  }
  return found.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.from.localeCompare(b.from));
}

/** One uncertain forecast of a little rain is worth showing, but not worth disturbing the farmer. */
export const worthANotice = (d: Danger) => d.kind !== 'rain' || d.likely;

export interface GoodDay {
  date: string;
  spray: boolean;
  water: boolean;
  cut: boolean;
}

/** Which work suits each day. Spraying and cutting need the next day dry too. */
export function goodDays(days: DayWeather[], today: string): GoodDay[] {
  return days.flatMap((d, i) => {
    if (d.date < today) return [];
    const next = days[i + 1];
    const dry = !rainPossible(d, WET_MM) && !(next && rainPossible(next, WET_MM));
    return {
      date: d.date,
      spray: dry && (d.morning_wind_kmh ?? 0) <= SPRAY_WIND_KMH && (d.temp_max_c ?? 0) < HOT_C,
      water: !rainLikely(d) && !(next && rainLikely(next)) && (d.gust_kmh ?? 0) < STRONG_GUST_KMH,
      cut: dry,
    };
  });
}

// --- Words ---

const WEEKDAYS: Record<Lang, string[]> = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  gu: ['રવિ', 'સોમ', 'મંગળ', 'બુધ', 'ગુરુ', 'શુક્ર', 'શનિ'],
  hi: ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'],
};
const CROPS: Record<string, Record<Lang, string>> = {
  wheat: { en: 'wheat', gu: 'ઘઉં', hi: 'गेहूं' },
  groundnut: { en: 'groundnut', gu: 'મગફળી', hi: 'मूंगफली' },
  cotton: { en: 'cotton', gu: 'કપાસ', hi: 'कपास' },
  tomato: { en: 'tomato', gu: 'ટામેટા', hi: 'टमाटर' },
};

const WORDS: Record<Lang, Record<DangerKind, [title: string, advice: string]> & Record<'today' | 'tomorrow' | 'to' | 'likely' | 'possible' | 'over' | 'overAdvice', string>> = {
  en: {
    today: 'today', tomorrow: 'tomorrow', to: '{a} to {b}', likely: 'likely', possible: 'possible',
    storm: ['Lightning possible: {when}', 'Do not work in the open field or stand under a tree. Stay inside a proper house.'],
    harvestRain: ['Rain {sure}, {crop} is ready: {when}', 'Cut or pick the ripe crop before the rain. Keep it inside or cover it well. About {n} mm.'],
    heavyRain: ['Heavy rain {sure}: {when}', 'Open the drains so that water does not stand. Do not spray, water or put fertilizer. About {n} mm.'],
    cold: ['Very cold: {when}', 'Give light water in the evening. Cover small plants at night. Down to {n}°C.'],
    wind: ['Strong wind: {when}', 'Do not water or spray. Tie and support tall plants. Up to {n} km/h.'],
    heat: ['Very hot: {when}', 'Water early in the morning. Do not spray in the afternoon. Up to {n}°C.'],
    rain: ['Rain {sure}: {when}', 'Do not spray, water or put fertilizer just before it. About {n} mm.'],
    over: 'Good news: rain is not expected now ({when})', overAdvice: 'The forecast changed. Open the app and plan your work again.',
  },
  gu: {
    today: 'આજે', tomorrow: 'કાલે', to: '{a} થી {b}', likely: 'આવશે એવું લાગે છે', possible: 'આવી શકે',
    storm: ['વીજળી પડી શકે: {when}', 'ખુલ્લા ખેતરમાં કામ ન કરો, ઝાડ નીચે ઊભા ન રહો. પાકા ઘરમાં રહો.'],
    harvestRain: ['વરસાદ {sure}, {crop} તૈયાર છે: {when}', 'વરસાદ પહેલાં પાકેલો પાક લઈ લો. અંદર રાખો અથવા સારી રીતે ઢાંકો. લગભગ {n} મીમી.'],
    heavyRain: ['ભારે વરસાદ {sure}: {when}', 'પાણી ન ભરાય એ માટે નીક ખોલો. છંટકાવ, પિયત કે ખાતર ન આપો. લગભગ {n} મીમી.'],
    cold: ['ખૂબ ઠંડી: {when}', 'સાંજે હળવું પાણી આપો. નાના છોડ રાત્રે ઢાંકો. {n}°C સુધી.'],
    wind: ['ભારે પવન: {when}', 'પાણી કે છંટકાવ ન કરો. ઊંચા છોડને ટેકો આપો. {n} કિમી/કલાક સુધી.'],
    heat: ['ખૂબ ગરમી: {when}', 'વહેલી સવારે પાણી આપો. બપોરે છંટકાવ ન કરો. {n}°C સુધી.'],
    rain: ['વરસાદ {sure}: {when}', 'તેની પહેલાં છંટકાવ, પિયત કે ખાતર ન આપો. લગભગ {n} મીમી.'],
    over: 'સારા સમાચાર: હવે વરસાદ દેખાતો નથી ({when})', overAdvice: 'આગાહી બદલાઈ છે. એપ ખોલો અને કામ ફરી ગોઠવો.',
  },
  hi: {
    today: 'आज', tomorrow: 'कल', to: '{a} से {b}', likely: 'होने की उम्मीद', possible: 'हो सकती है',
    storm: ['बिजली गिर सकती है: {when}', 'खुले खेत में काम न करें, पेड़ के नीचे न खड़े हों। पक्के घर में रहें।'],
    harvestRain: ['बारिश {sure}, {crop} तैयार है: {when}', 'बारिश से पहले पकी फसल काट या चुन लें। अंदर रखें या अच्छी तरह ढकें। लगभग {n} मिमी।'],
    heavyRain: ['भारी बारिश {sure}: {when}', 'पानी न भरे, इसलिए नाली खोलें। छिड़काव, सिंचाई या खाद न डालें। लगभग {n} मिमी।'],
    cold: ['बहुत ठंड: {when}', 'शाम को हल्का पानी दें। छोटे पौधे रात में ढकें। {n}°C तक।'],
    wind: ['तेज़ हवा: {when}', 'पानी न दें, छिड़काव न करें। ऊंचे पौधों को सहारा दें। {n} किमी/घंटा तक।'],
    heat: ['बहुत गर्मी: {when}', 'सुबह जल्दी पानी दें। दोपहर में छिड़काव न करें। {n}°C तक।'],
    rain: ['बारिश {sure}: {when}', 'उससे ठीक पहले छिड़काव, सिंचाई या खाद न डालें। लगभग {n} मिमी।'],
    over: 'अच्छी खबर: अब बारिश की उम्मीद नहीं ({when})', overAdvice: 'अनुमान बदल गया है। ऐप खोलें और काम फिर से तय करें।',
  },
};

function dayName(day: string, today: string, lang: Lang): string {
  if (day === today) return WORDS[lang].today;
  if (day === addDays(today, 1)) return WORDS[lang].tomorrow;
  const [, month, date] = day.split('-').map(Number);
  return `${WEEKDAYS[lang][new Date(Date.parse(day)).getUTCDay()]} ${date}/${month}`;
}

function when(d: { from: string; to: string }, today: string, lang: Lang): string {
  const from = d.from < today ? today : d.from;
  const a = dayName(from, today, lang);
  return d.to > from ? WORDS[lang].to.replace('{a}', a).replace('{b}', dayName(d.to, today, lang)) : a;
}

export function dangerText(d: Danger, lang: Lang, today: string): { title: string; body: string } {
  const words = WORDS[lang];
  const fill = (text: string) =>
    text
      .replace('{when}', when(d, today, lang))
      .replace('{sure}', words[d.likely ? 'likely' : 'possible'])
      .replace('{crop}', d.crops.map((c) => CROPS[c]?.[lang] ?? c).join(', '))
      .replace('{n}', String(Math.round(d.amount)));
  return { title: fill(words[d.kind][0]), body: fill(words[d.kind][1]) };
}

// --- What changed since the farmer was last told ---

export type Told = Pick<Danger, 'kind' | 'from' | 'to' | 'likely'>;
const RAINY: DangerKind[] = ['rain', 'heavyRain', 'harvestRain'];
const meets = (a: Told, b: Told) => a.from <= addDays(b.to, 1) && b.from <= addDays(a.to, 1);

/** New or more certain dangers, rain that is no longer expected, and what the farmer knows after this. */
export function whatChanged(told: Told[], now: Danger[], checkedUntil: string, today: string) {
  const news = now.filter((d) => worthANotice(d) && !told.some((o) => o.kind === d.kind && meets(o, d) && (o.likely || !d.likely)));
  const over = told.filter(
    (o) =>
      RAINY.includes(o.kind) && o.likely && o.from > today && o.to <= checkedUntil && !now.some((d) => RAINY.includes(d.kind) && meets(o, d))
  );
  const next: Told[] = now
    .filter((d) => news.includes(d) || told.some((o) => o.kind === d.kind && meets(o, d)))
    .map(({ kind, from, to, likely }) => ({ kind, from, to, likely }));
  return { news, over: over.slice(0, 1), told: next };
}

export function overText(d: Told, lang: Lang, today: string) {
  return { title: WORDS[lang].over.replace('{when}', when(d, today, lang)), body: WORDS[lang].overAdvice };
}
