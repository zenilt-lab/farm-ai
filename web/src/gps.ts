import { KeepAwake } from '@capacitor-community/keep-awake';
import type { GpsFix } from './geo';

export type GpsProblem = 'blocked' | 'searching';

/**
 * Follows the phone's position about once a second. Uses the web view's own GPS rather than
 * @capacitor/geolocation, whose Android version only asks for a position every 10 seconds.
 */
export function watchGps(onFix: (fix: GpsFix) => void, onProblem: (p: GpsProblem) => void): () => void {
  if (!navigator.geolocation) {
    onProblem('blocked');
    return () => undefined;
  }
  const id = navigator.geolocation.watchPosition(
    ({ coords, timestamp }) =>
      onFix({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, time: timestamp }),
    (err) => onProblem(err.code === err.PERMISSION_DENIED ? 'blocked' : 'searching'),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 }
  );
  return () => navigator.geolocation.clearWatch(id);
}

/** GPS stops when the screen turns off, so the screen stays on during a walk. */
export function keepScreenOn(on: boolean) {
  (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()).catch(() => undefined);
}
