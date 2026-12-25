/** Distances, areas and GPS clean-up. Points are [latitude, longitude]. */
export type LatLng = [number, number];

export interface GpsFix {
  lat: number;
  lng: number;
  /** The phone's own guess of its error, in metres */
  accuracy: number;
  /** Milliseconds */
  time: number;
}

const EARTH_M = 6_371_000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Flat x/y in metres around a point. Accurate enough at farm size. */
function toXY([lat, lng]: LatLng, origin: LatLng): [number, number] {
  return [rad(lng - origin[1]) * EARTH_M * Math.cos(rad(origin[0])), rad(lat - origin[0]) * EARTH_M];
}

export function distanceM(a: LatLng, b: LatLng): number {
  const [x, y] = toXY(b, a);
  return Math.hypot(x, y);
}

export function pathLengthM(points: LatLng[]): number {
  return points.reduce((sum, p, i) => (i ? sum + distanceM(points[i - 1], p) : 0), 0);
}

export function areaHa(points: LatLng[]): number {
  if (points.length < 3) return 0;
  const xy = points.map((p) => toXY(p, points[0]));
  const twice = xy.reduce((sum, [x, y], i) => {
    const [nx, ny] = xy[(i + 1) % xy.length];
    return sum + x * ny - nx * y;
  }, 0);
  return Math.abs(twice) / 2 / 10_000;
}

/** True when the border crosses itself, usually because corners were tapped out of order. */
export function crossesItself(points: LatLng[]): boolean {
  const n = points.length;
  const xy = points.map((p) => toXY(p, points[0]));
  const side = (a: number[], b: number[], c: number[]) =>
    Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // neighbouring sides share a corner
      const [a, b, c, d] = [xy[i], xy[i + 1], xy[j], xy[(j + 1) % n]];
      if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) return true;
    }
  }
  return false;
}

/** Keeps the real corners and drops the tiny wobbles between them (Douglas-Peucker). */
export function simplify(points: LatLng[], toleranceM: number): LatLng[] {
  if (points.length < 3) return points;
  const xy = points.map((p) => toXY(p, points[0]));
  const [ax, ay] = xy[0];
  const [bx, by] = xy[xy.length - 1];
  const len = Math.hypot(bx - ax, by - ay);
  let far = 0;
  let farM = 0;
  xy.forEach(([x, y], i) => {
    const d = len ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / len : Math.hypot(x - ax, y - ay);
    if (d > farM) [far, farM] = [i, d];
  });
  if (farM <= toleranceM) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, far + 1), toleranceM).slice(0, -1), ...simplify(points.slice(far), toleranceM)];
}

export type SignalQuality = 'good' | 'ok' | 'weak';

export function signalQuality(accuracyM: number): SignalQuality {
  return accuracyM <= 8 ? 'good' : accuracyM <= MAX_ERROR_M ? 'ok' : 'weak';
}

const MAX_ERROR_M = 20;
const MAX_WALK_SPEED = 3; // metres a second; faster than this is a GPS jump
const MAX_JUMPS_IN_A_ROW = 3; // then the jump was real, such as after a gap in the signal
const MIN_STEP_M = 3;
const DRIFT = 3; // how quickly we trust new positions, in metres a second

/** Turns raw GPS positions into a clean walked line: drops weak fixes and jumps, then smooths. */
export class WalkTracker {
  points: LatLng[];
  private at: LatLng | null = null;
  private variance = 0;
  private time = 0;
  private jumps = 0;

  constructor(points: LatLng[] = []) {
    this.points = points;
  }

  /** Call after a pause, so the gap is not mistaken for a jump. */
  restart() {
    this.at = null;
  }

  add(fix: GpsFix) {
    if (fix.accuracy > MAX_ERROR_M) return;
    const raw: LatLng = [fix.lat, fix.lng];
    const error = Math.max(fix.accuracy, 1);
    if (!this.at) {
      this.at = raw;
      this.variance = error ** 2;
    } else {
      const seconds = Math.max((fix.time - this.time) / 1000, 0.1);
      if (distanceM(this.at, raw) > MAX_WALK_SPEED * seconds + error && ++this.jumps <= MAX_JUMPS_IN_A_ROW) return;
      if (this.jumps > MAX_JUMPS_IN_A_ROW) {
        this.at = raw;
        this.variance = error ** 2;
      } else {
        this.variance += seconds * DRIFT ** 2;
        const trust = this.variance / (this.variance + error ** 2);
        this.at = [this.at[0] + trust * (raw[0] - this.at[0]), this.at[1] + trust * (raw[1] - this.at[1])];
        this.variance *= 1 - trust;
      }
    }
    this.jumps = 0;
    this.time = fix.time;
    const last = this.points[this.points.length - 1];
    if (!last || distanceM(last, this.at) >= MIN_STEP_M) this.points = [...this.points, this.at];
  }

  /** The finished border: walked line without the wobbles, and without the overlap at the start. */
  border(): LatLng[] {
    let pts = this.points;
    if (pts.length < 4) return pts;
    // People walk a little past where they began. Cut the line where it comes closest to the start.
    const total = pathLengthM(pts);
    let walked = 0;
    let end = pts.length - 1;
    let closest = Infinity;
    for (let i = 1; i < pts.length; i++) {
      walked += distanceM(pts[i - 1], pts[i]);
      const d = distanceM(pts[0], pts[i]);
      if (walked > total * 0.7 && d < closest) [closest, end] = [d, i];
    }
    if (closest < 15) pts = pts.slice(0, end + 1);
    const slim = simplify(pts, 2);
    const closed = slim.length > 3 && distanceM(slim[0], slim[slim.length - 1]) < MIN_STEP_M * 2;
    return (closed ? slim.slice(0, -1) : slim).map(([a, b]) => [Number(a.toFixed(6)), Number(b.toFixed(6))]);
  }
}
