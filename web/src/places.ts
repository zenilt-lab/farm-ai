import { distanceM, type LatLng } from './geo';

export interface Place {
  name: string;
  /** Taluka, or district and state for a place outside Gujarat. Many villages share a name. */
  area: string;
  at: LatLng;
}

interface Listed extends Place {
  town: boolean;
  key: string;
  bones: string;
}

// Gujarati and Hindi letters sit in the same order, 0x180 apart
const CONSONANTS: Record<number, string> = {
  0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'n', 0x1a: 'ch', 0x1b: 'ch', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'n', 0x1f: 't',
  0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n', 0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n', 0x29: 'n', 0x2a: 'p',
  0x2b: 'f', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm', 0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x34: 'l', 0x35: 'v',
  0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
};
const VOWELS: Record<number, string> = {
  0x05: 'a', 0x06: 'a', 0x07: 'i', 0x08: 'i', 0x09: 'u', 0x0a: 'u', 0x0b: 'ru', 0x0d: 'e', 0x0f: 'e', 0x10: 'ai', 0x11: 'o', 0x13: 'o', 0x14: 'au',
  0x3e: 'a', 0x3f: 'i', 0x40: 'i', 0x41: 'u', 0x42: 'u', 0x43: 'ru', 0x45: 'e', 0x47: 'e', 0x48: 'ai', 0x49: 'o', 0x4b: 'o', 0x4c: 'au',
  0x01: 'n', 0x02: 'n',
};

const isIndic = (text: string) => /[\u0900-\u097f\u0a80-\u0aff]/.test(text);

/** ગોંડલ and गोंडल become "gondl": the short "a" between letters is not written, so it stays out. */
export function toEnglishLetters(text: string): string {
  return Array.from(text, (letter) => {
    const code = letter.charCodeAt(0);
    if (!isIndic(letter)) return letter;
    const place = code & 0x7f;
    return CONSONANTS[place] ?? VOWELS[place] ?? '';
  }).join('');
}

/** People spell a village in many ways. The same sound gives the same key: Shivrajgarh and Sivrajgadh. */
function soundKey(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z ]/g, '')
    .replace(/chh/g, 'ch')
    .replace(/g(ad|ar)h\b/g, 'gad')
    .replace(/ph/g, 'f')
    .replace(/([bdgjkst])h/g, '$1')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/m(?=[pb])/g, 'n')
    .replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1')
    .trim();
}
const bonesOf = (key: string) => key[0] + key.slice(1).replace(/a/g, '').replace(/([^ ])\1+/g, '$1');

/** Other names of cities, by their bones, so that one line serves English, Gujarati and Hindi */
const OTHER_NAMES: Record<string, string> = {
  brod: 'vadodara', // Baroda
  amdvd: 'ahmedabad', // Amdavad, અમદાવાદ
  ahmdbd: 'ahmedabad', // Ahmadabad, अहमदाबाद
  mhesn: 'mehsana', // Mahesana, મહેસાણા
  morvi: 'morbi',
  dohd: 'dahod',
};

let list: Promise<Listed[]> | null = null;

/** Every village and town of Gujarat. It is inside the app, so it works without internet. */
export function loadPlaces(): Promise<Listed[]> {
  list ??= fetch(`${import.meta.env.BASE_URL}places-gujarat.json`)
    .then((res) => res.json())
    .then((talukas: Record<string, string>) =>
      Object.entries(talukas).flatMap(([area, rows]) =>
        rows.split('|').map((row) => {
          const [, name, star, lat, lng] = row.match(/^(.*?)(\*?),(\d+),(\d+)$/)!;
          const key = soundKey(name);
          return { name, area, at: [Number(lat) / 1000, Number(lng) / 1000] as LatLng, town: !!star, key, bones: bonesOf(key || ' ') };
        })
      )
    )
    .catch((e) => {
      list = null; // try again next time
      throw e;
    });
  return list;
}

/** The villages around a point, the nearest first. Only for Gujarat. */
export async function villagesNear(at: LatLng, withinM: number, limit: number): Promise<(Place & { away: number })[]> {
  const close = withinM / 100_000; // in degrees, a little more than needed
  return (await loadPlaces())
    .filter((p) => Math.abs(p.at[0] - at[0]) < close && Math.abs(p.at[1] - at[1]) < close * 1.2)
    .map(({ name, area, at: spot }) => ({ name, area, at: spot, away: distanceM(at, spot) }))
    .filter((p) => p.away <= withinM)
    .sort((a, b) => a.away - b.away)
    .slice(0, limit);
}

/** True when the two words differ by at most one letter; `typed` may be only the start of `whole`. */
function oneLetterOff(typed: string, whole: string): boolean {
  let i = 0;
  while (i < typed.length && typed[i] === whole[i]) i++;
  const rest = typed.slice(i + 1);
  return whole.startsWith(rest, i + 1) || whole.startsWith(typed.slice(i), i + 1) || whole.startsWith(rest, i);
}

/** The best matches first; among equal ones a town, then the nearest. */
export function matchPlaces(all: Listed[], typed: string, near: LatLng | null, limit = 6): Place[] {
  const indic = isIndic(typed);
  let word = soundKey(toEnglishLetters(typed));
  if (word.length < 2) return [];
  word = soundKey(OTHER_NAMES[bonesOf(word)] ?? word);
  const bones = bonesOf(word);
  const rank = (p: Listed) => {
    const full = indic ? p.bones : p.key;
    const part = indic ? bones : word;
    if (full === part) return 0;
    if (full.startsWith(part)) return 1;
    if (full.includes(` ${part}`)) return 2;
    if (!indic && bones.length >= 4 && p.bones.startsWith(bones)) return 3;
    if (part.length >= 5 && oneLetterOff(part, full)) return 4;
    return 9;
  };
  return all
    .map((p) => ({ p, rank: rank(p) }))
    .filter((m) => m.rank < 9)
    .map(({ p, rank: r }) => ({ p, score: r * 10_000 - (p.town ? 12_000 : 0) + (near ? distanceM(near, p.at) / 1000 : p.name.length) }))
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map(({ p }) => p);
}

const PLACE_KINDS = ['city', 'district', 'locality', 'county'];

/** Places in the rest of India, while typing. Free service of OpenStreetMap data. */
export async function searchOnline(typed: string, near: LatLng | null, signal?: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({ q: toEnglishLetters(typed).trim(), limit: '8', bbox: '68,6.5,97.5,37.5', lang: 'en' });
  PLACE_KINDS.forEach((kind) => params.append('layer', kind));
  if (near) {
    params.set('lat', near[0].toFixed(1)); // roughly is enough, the exact farm stays private
    params.set('lon', near[1].toFixed(1));
  }
  const res = await fetch(`https://photon.komoot.io/api/?${params}`, { signal });
  if (!res.ok) throw new Error(`Search ${res.status}`);
  const { features } = await res.json();
  return features
    .filter((f: any) => f.properties.countrycode === 'IN' && f.properties.name)
    .map((f: any) => ({
      name: f.properties.name,
      area: [f.properties.county ?? f.properties.city, f.properties.state].filter(Boolean).join(', '),
      at: [f.geometry.coordinates[1], f.geometry.coordinates[0]],
    }));
}

/** Drops the same place found twice */
export function uniquePlaces(places: Place[]): Place[] {
  return places.filter((p, i) => !places.slice(0, i).some((q) => q.name === p.name && distanceM(q.at, p.at) < 5000));
}
