import React, { useEffect, useRef, useState } from 'react';
import { Flag, Footprints, Hand, MapPin, Pause, Play } from 'lucide-react';
import { cacheLoad, cacheRemove, cacheSave } from '../api';
import { areaHa, isUsable, pathLengthM, WalkTracker, type GpsFix, type LatLng } from '../geo';
import { keepScreenOn } from '../gps';
import { useI18n } from '../i18n';
import { GpsSignal } from './GpsSignal';

const SMALLEST_HA = 0.005; // 50 square metres: below this the GPS error of a walk is as big as the plot
const REAL_WALK_M = 12;

interface SavedWalk {
  points: LatLng[];
  seconds: number;
}

/** Records a walk around a field: live time, distance and area, with pause and finish. */
export function WalkPanel({
  id,
  fix,
  onTrack,
  onFinish,
  onCornersInstead,
  onTapInstead,
  onBack,
}: {
  /** Names the unfinished walk, so it survives the app closing (a phone call, an empty battery) */
  id: string;
  fix: GpsFix | null;
  onTrack: (points: LatLng[]) => void;
  onFinish: (border: LatLng[]) => void;
  onCornersInstead: () => void;
  onTapInstead: () => void;
  onBack: () => void;
}) {
  const { t, formatArea } = useI18n();
  const cacheKey = `walk_${id}`;
  const [saved] = useState(() => cacheLoad<SavedWalk>(cacheKey));
  const tracker = useRef(new WalkTracker(saved?.points));
  const [points, setPoints] = useState(tracker.current.points);
  const [seconds, setSeconds] = useState(saved?.seconds ?? 0);
  const [walking, setWalking] = useState(false);
  const [problem, setProblem] = useState<'small' | 'weak' | null>(null);
  const [hint, setHint] = useState(saved ? t('walkKept') : '');

  useEffect(() => onTrack(points), [points]);

  useEffect(() => {
    if (!walking) return;
    keepScreenOn(true);
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => {
      clearInterval(timer);
      keepScreenOn(false);
    };
  }, [walking]);

  useEffect(() => {
    if (!walking || !fix) return;
    tracker.current.add(fix);
    if (tracker.current.points !== points) {
      setPoints(tracker.current.points);
      cacheSave(cacheKey, { points: tracker.current.points, seconds });
    }
  }, [fix, walking]);

  const toggle = () => {
    if (!walking) tracker.current.restart();
    setHint('');
    setProblem(null);
    setWalking(!walking);
  };

  const finish = () => {
    const border = tracker.current.border();
    if (border.length < 3 || areaHa(border) < SMALLEST_HA) {
      const why = pathLengthM(points) >= REAL_WALK_M ? 'small' : fix && !isUsable(fix) ? 'weak' : null;
      setProblem(why);
      setHint(t(why === 'small' ? 'tooSmallToWalk' : why === 'weak' ? 'tooWeakForGps' : 'walkTooShort'));
      return;
    }
    cacheRemove(cacheKey);
    onFinish(border);
  };

  const leave = (go: () => void) => () => {
    cacheRemove(cacheKey);
    go();
  };

  const started = points.length > 0 || walking;
  const stats = [
    [t('time'), `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`],
    [t('distance'), `${Math.round(pathLengthM(points))} m`],
    [t('area'), formatArea(areaHa(points))],
  ];

  return (
    <div className="farm-card space-y-3 p-4">
      <GpsSignal fix={fix} />
      {started && (
        <div className="grid grid-cols-3 gap-2 text-center">
          {stats.map(([name, value]) => (
            <div key={name}>
              <div className="text-lg font-extrabold tabular-nums">{value}</div>
              <div className="text-sm text-farm-muted">{name}</div>
            </div>
          ))}
        </div>
      )}
      <p className="text-base">{hint || t(started ? 'walkGo' : 'walkReady')}</p>
      <div className="flex gap-2">
        {started ? (
          <>
            <button type="button" onClick={toggle} className="farm-btn-secondary flex-1">
              {walking ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />} {t(walking ? 'pause' : 'resume')}
            </button>
            <button type="button" onClick={finish} className="farm-btn-primary flex-1">
              <Flag className="h-5 w-5" /> {t('finish')}
            </button>
          </>
        ) : (
          <button type="button" onClick={toggle} disabled={!fix} className="farm-btn-primary flex-1">
            <Footprints className="h-5 w-5" /> {t('walkStart')}
          </button>
        )}
      </div>
      {problem && (
        <div className="space-y-2">
          {problem === 'small' && (
            <button type="button" onClick={leave(onCornersInstead)} className="farm-btn-secondary w-full">
              <MapPin className="h-5 w-5" /> {t('cornersIt')}
            </button>
          )}
          <button type="button" onClick={leave(onTapInstead)} className="farm-btn-secondary w-full">
            <Hand className="h-5 w-5" /> {t('tapIt')}
          </button>
        </div>
      )}
      {!walking && (
        <button
          type="button"
          onClick={leave(onBack)}
          className="w-full py-2 text-base font-semibold text-farm-muted"
        >
          {t('cancel')}
        </button>
      )}
    </div>
  );
}
