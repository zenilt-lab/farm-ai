/**
 * Finds ponds, rivers and canals near a farm. Two free sources help each other: a satellite map of where water has
 * stood since 1984, and the open map, which knows names and canals. For Gujarat the open map is inside the app.
 * Neither can see wells or very small ponds.
 */
import { distanceM, outsideBy, type LatLng } from './geo';
import { findDistrict } from './land';

/** "water" was seen only from space, which cannot tell a pond from a river */
export type WaterKind = 'pond' | 'river' | 'canal' | 'water';

export interface NearbyWater {
  kind: WaterKind;
  name: string;
  /** From the farm border. 0 when it is on the farm. */
  metres: number;
  /** Its nearest point */
  at: LatLng;
}

export interface WaterSearch {
  found: NearbyWater[];
  /** False when a source could not be reached, so that "nothing found" is not told as a fact */
  complete: boolean;
}

const LOOK_M = 2000;
const TIMEOUT_MS = 12_000;
const SAME_WATER_M = 150; // water seen from space this close to a drawn river is that river
const SAME_SEEN_M = 400; // a river that dries in parts looks like many ponds
const MOST_SHOWN = 4;

const ZOOM = 13; // the closest level of this map, about 18 metres per dot in Gujarat
const TILE = 256;
const WET_SHARE = 0.25; // of the times the satellite looked. Less is a flooded field, not a pond.
const FEWEST_DOTS = 4; // about 1,200 square metres
const TILES = 'https://storage.googleapis.com/global-surface-water/tiles2021/occurrence';
const OPEN_MAP = 'https://overpass-api.de/api/interpreter';

const WORLD = TILE * 2 ** ZOOM;
const toDot = ([lat, lng]: LatLng): [number, number] => [
  ((lng + 180) / 360) * WORLD,
  ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * WORLD,
];
const fromDot = (x: number, y: number): LatLng => [
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / WORLD))) * 180) / Math.PI,
  (x / WORLD) * 360 - 180,
];

const fromFarm = (at: LatLng, farm: LatLng[]) => outsideBy(at, farm).metres;

async function tilePixels(x: number, y: number, signal: AbortSignal): Promise<Uint8ClampedArray> {
  const res = await fetch(`${TILES}/${ZOOM}/${x}/${y}.png`, { signal });
  if (!res.ok) throw new Error(`Water map ${res.status}`);
  const image = await createImageBitmap(await res.blob());
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE;
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, TILE, TILE).data;
}

/** Standing water seen from space. Dots that touch are one pond. */
async function seenFromSpace(farm: LatLng[], signal: AbortSignal): Promise<NearbyWater[]> {
  const dots = farm.map(toDot);
  const reach = LOOK_M / distanceM(farm[0], fromDot(dots[0][0] + 1, dots[0][1]));
  const [left, right] = [Math.min(...dots.map((d) => d[0])) - reach, Math.max(...dots.map((d) => d[0])) + reach];
  const [top, bottom] = [Math.min(...dots.map((d) => d[1])) - reach, Math.max(...dots.map((d) => d[1])) + reach];

  const jobs: Promise<void>[] = [];
  const wet = new Map<string, [number, number]>();
  for (let tx = Math.floor(left / TILE); tx <= Math.floor(right / TILE); tx++) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor(bottom / TILE); ty++) {
      jobs.push(
        tilePixels(tx, ty, signal).then((data) => {
          for (let i = 0; i < TILE * TILE; i++) {
            // The colour runs from red (rarely wet) to blue (always wet)
            if (!data[i * 4 + 3] || data[i * 4 + 2] < WET_SHARE * 255) continue;
            const [x, y] = [tx * TILE + (i % TILE), ty * TILE + Math.floor(i / TILE)];
            if (x >= left && x <= right && y >= top && y <= bottom) wet.set(`${x},${y}`, [x, y]);
          }
        })
      );
    }
  }
  await Promise.all(jobs);

  const ponds: NearbyWater[] = [];
  for (const [key, start] of wet) {
    if (!wet.delete(key)) continue;
    const pond = [start];
    for (let i = 0; i < pond.length; i++) {
      const [x, y] = pond[i];
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const next = wet.get(`${x + dx},${y + dy}`);
          if (next) {
            wet.delete(`${x + dx},${y + dy}`);
            pond.push(next);
          }
        }
      }
    }
    if (pond.length < FEWEST_DOTS) continue;
    const spots = pond.map(([x, y]) => fromDot(x + 0.5, y + 0.5)).map((at) => ({ at, metres: fromFarm(at, farm) }));
    const { at, metres } = spots.reduce((a, b) => (b.metres < a.metres ? b : a));
    if (metres <= LOOK_M) ponds.push({ kind: 'water', name: '', metres, at });
  }
  return ponds;
}

/** A river, canal or pond that people have drawn on the open map */
interface Drawn {
  kind: WaterKind;
  name: string;
  line: LatLng[];
}

const KINDS: Record<string, WaterKind> = { c: 'canal', r: 'river', s: 'river', p: 'pond' };
let gujarat: Promise<string[]> | null = null;

/** Each row is "kind;name;lat,lng,step,step,...", in ten-thousandths of a degree. */
async function drawnInGujarat(): Promise<Drawn[]> {
  gujarat ??= fetch(`${import.meta.env.BASE_URL}water-gujarat.json`)
    .then((res) => res.json())
    .catch((e) => {
      gujarat = null; // try again next time
      throw e;
    });
  return (await gujarat).map((row) => {
    const [kind, name, numbers] = row.split(';');
    const steps = numbers.split(',').map(Number);
    const line: LatLng[] = [];
    let [lat, lng] = [0, 0];
    for (let i = 0; i < steps.length; i += 2) {
      lat += steps[i];
      lng += steps[i + 1];
      line.push([lat / 1e4, lng / 1e4]);
    }
    return { kind: KINDS[kind], name, line };
  });
}

const kindOf = (tags: Record<string, string>): WaterKind => {
  if (tags.waterway === 'canal' || tags.water === 'canal') return 'canal';
  return tags.waterway || tags.water === 'river' || tags.water === 'stream' ? 'river' : 'pond';
};

/** The same map from its free online service, for farms outside Gujarat */
async function drawnOnline(farm: LatLng[], signal: AbortSignal): Promise<Drawn[]> {
  const around = `(around:${LOOK_M + 500},${farm[0].map((x) => x.toFixed(4))})`;
  const query =
    `[out:json][timeout:12];(way${around}[waterway~"^(river|stream|canal)$"];` +
    `nwr${around}[natural=water];nwr${around}[landuse=reservoir];);out tags geom;`;
  const res = await fetch(OPEN_MAP, { method: 'POST', body: new URLSearchParams({ data: query }), signal });
  if (!res.ok) throw new Error(`Open map ${res.status}`);
  const { elements } = await res.json();
  return elements.flatMap((e: any): Drawn[] =>
    (e.geometry ? [e.geometry] : (e.members ?? []).map((m: any) => m.geometry ?? [])).map((points: any[]) => ({
      kind: kindOf(e.tags ?? {}),
      name: e.tags?.['name:en'] ?? e.tags?.name ?? '',
      line: points.filter(Boolean).map((p): LatLng => [p.lat, p.lon]),
    }))
  );
}

/** The corners of a line and points between them, at most 20 metres apart */
function alongLine(line: LatLng[]): LatLng[] {
  return line.flatMap((p, i) => {
    const before = line[i - 1];
    const parts = before ? Math.min(200, Math.ceil(distanceM(before, p) / 20)) : 1;
    return Array.from({ length: parts }, (_, k): LatLng => {
      const f = (k + 1) / parts;
      return before ? [before[0] + f * (p[0] - before[0]), before[1] + f * (p[1] - before[1])] : p;
    });
  });
}

/** Leaves out what is far away. A box is enough here, and quick for thousands of rows. */
function around(farm: LatLng[], drawn: Drawn[]): Drawn[] {
  const lat = LOOK_M / 110_000;
  const lng = lat / Math.cos((farm[0][0] * Math.PI) / 180);
  const [south, north] = [Math.min(...farm.map((p) => p[0])) - lat, Math.max(...farm.map((p) => p[0])) + lat];
  const [west, east] = [Math.min(...farm.map((p) => p[1])) - lng, Math.max(...farm.map((p) => p[1])) + lng];
  return drawn
    .filter(({ line }) => {
      const [lats, lngs] = [line.map((p) => p[0]), line.map((p) => p[1])];
      return Math.max(...lats) >= south && Math.min(...lats) <= north && Math.max(...lngs) >= west && Math.min(...lngs) <= east;
    })
    .map((d) => ({ ...d, line: alongLine(d.line).filter((p) => p[0] >= south && p[0] <= north && p[1] >= west && p[1] <= east) }));
}

const byDistance = (list: NearbyWater[]) => [...list].sort((a, b) => a.metres - b.metres);

/** One line for each water: a river comes in many pieces, and both sources can know the same pond. */
export function mergeWater(farm: LatLng[], drawn: Drawn[], seen: NearbyWater[]): NearbyWater[] {
  const kept: NearbyWater[] = [];
  const nearest = drawn.flatMap(({ kind, name, line }): NearbyWater[] => {
    const spots = line.map((at) => ({ at, metres: fromFarm(at, farm) })).filter((spot) => spot.metres <= LOOK_M);
    return spots.length ? [{ kind, name, ...spots.reduce((a, b) => (b.metres < a.metres ? b : a)) }] : [];
  });
  // Pieces of a river without a name belong to the river that has one
  for (const w of byDistance(nearest)) {
    const same = kept.find((k) => k.kind === w.kind && (w.kind === 'pond' ? distanceM(k.at, w.at) < SAME_WATER_M : !k.name || !w.name || k.name === w.name));
    if (!same) kept.push(w);
    else same.name ||= w.name;
  }
  for (const w of byDistance(seen)) {
    const known = drawn.some(({ line }) => line.some((p) => distanceM(p, w.at) < SAME_WATER_M));
    if (!known && !kept.some((k) => k.kind === 'water' && distanceM(k.at, w.at) < SAME_SEEN_M)) kept.push(w);
  }
  // The nearest few, but always the nearest river and canal, because they matter most
  const sorted = byDistance(kept);
  const must = (['river', 'canal'] as const).flatMap((kind) => sorted.find((w) => w.kind === kind) ?? []);
  return byDistance([...new Set([...must, ...sorted])].slice(0, MOST_SHOWN));
}

async function drawnNear(farm: LatLng[], signal: AbortSignal) {
  return around(farm, (await findDistrict(farm[0])) ? await drawnInGujarat() : await drawnOnline(farm, signal));
}

export async function findWater(farm: LatLng[]): Promise<WaterSearch> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const [drawn, seen] = await Promise.allSettled([drawnNear(farm, stop.signal), seenFromSpace(farm, stop.signal)]);
    const found = mergeWater(farm, drawn.status === 'fulfilled' ? drawn.value : [], seen.status === 'fulfilled' ? seen.value : []);
    return { found, complete: drawn.status === 'fulfilled' && seen.status === 'fulfilled' };
  } finally {
    clearTimeout(timer);
  }
}
