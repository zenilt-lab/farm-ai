import type { LatLng } from './geo';

const DAY = 86_400_000;
const RAD = Math.PI / 180;
const EDGE = -0.833; // the sun's upper edge touches the horizon, with the bending of light in the air

export interface SunPlace {
  /** Degrees above the horizon, below zero at night */
  height: number;
  /** Degrees from north over east */
  direction: number;
  /** By day 0 at sunrise and 1 at sunset, by night 0 at sunset and 1 at the next sunrise */
  across: number;
}

/** Where the sun turns on a day: worked out from the date and the place, so it is right without internet. */
function turn(at: number) {
  const d = at / DAY - 10957.5; // days since noon on 1 January 2000
  const g = (357.529 + 0.98560028 * d) * RAD;
  const mean = 280.459 + 0.98564736 * d;
  const long = (mean + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const tilt = 23.439 * RAD;
  const right = Math.atan2(Math.cos(tilt) * Math.sin(long), Math.cos(long)) / RAD;
  const ahead = ((((mean - right + 180) % 360) + 360) % 360) - 180;
  return { down: Math.asin(Math.sin(tilt) * Math.sin(long)), minutes: ahead * 4 };
}

/** Sunrise and sunset around the noon that is nearest to this moment */
export function sunTimes(at: number, [lat, lng]: LatLng): { rise: number; set: number } {
  const east = (lng / 360) * DAY;
  const noonUtc = (Math.floor((at + east) / DAY) + 0.5) * DAY - east;
  const { down, minutes } = turn(noonUtc);
  const noon = noonUtc - minutes * 60_000;
  const cos = (Math.sin(EDGE * RAD) - Math.sin(lat * RAD) * Math.sin(down)) / (Math.cos(lat * RAD) * Math.cos(down));
  const half = (Math.acos(Math.min(1, Math.max(-1, cos))) / (2 * Math.PI)) * DAY;
  return { rise: noon - half, set: noon + half };
}

export function sunAt(at: number, place: LatLng): SunPlace {
  const [lat, lng] = place;
  const { down, minutes } = turn(at);
  const hour = (((at % DAY) / DAY) * 360 + lng + minutes / 4 - 180) * RAD;
  const height = Math.asin(Math.sin(lat * RAD) * Math.sin(down) + Math.cos(lat * RAD) * Math.cos(down) * Math.cos(hour));
  const direction = Math.atan2(-Math.sin(hour) * Math.cos(down), Math.sin(down) * Math.cos(lat * RAD) - Math.cos(down) * Math.sin(lat * RAD) * Math.cos(hour));
  const { rise, set } = sunTimes(at, place);
  const across =
    at < rise ? (at - sunTimes(at - DAY, place).set) / (rise - sunTimes(at - DAY, place).set)
    : at <= set ? (at - rise) / (set - rise)
    : (at - set) / (sunTimes(at + DAY, place).rise - set);
  return { height: height / RAD, direction: (direction / RAD + 360) % 360, across };
}

export const isUp = (sun: SunPlace) => sun.height > EDGE;
/** Too dark to work without a lamp */
export const isDark = (sun: SunPlace) => sun.height < -6;
