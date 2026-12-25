import React, { useEffect, useRef, useState } from 'react';
import { Flag, Footprints, Pause, Play } from 'lucide-react';
import { cacheLoad, cacheRemove, cacheSave } from '../api';
import { areaHa, pathLengthM, signalQuality, WalkTracker, type GpsFix, type LatLng } from '../geo';
import { keepScreenOn } from '../gps';
import { useI18n } from '../i18n';

const SIGNAL = {
  good: { text: 'gpsGood', style: 'bg-green-100 text-green-900', bars: 3 },
  ok: { text: 'gpsOk', style: 'bg-amber-100 text-amber-900', bars: 2 },
  weak: { text: 'gpsWeak', style: 'bg-red-100 text-red-900', bars: 1 },
} as const;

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
  onBack,
}: {
  /** Names the unfinished walk, so it survives the app closing (a phone call, an empty battery) */
  id: string;
  fix: GpsFix | null;
  onTrack: (points: LatLng[]) => void;
  onFinish: (border: LatLng[]) => void;
  onBack: () => void;
}) {
  const { t, formatArea } = useI18n();
  const cacheKey = `walk_${id}`;
  const [saved] = useState(() => cacheLoad<SavedWalk>(cacheKey));
  const tracker = useRef(new WalkTracker(saved?.points));
  const [points, setPoints] = useState(tracker.current.points);
  const [seconds, setSeconds] = useState(saved?.seconds ?? 0);
  const [walking, setWalking] = useState(false);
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
    setWalking(!walking);
  };

  const finish = () => {
    const border = tracker.current.border();
    if (border.length < 3 || areaHa(border) < 0.005) {
      setHint(t('walkTooShort'));
      return;
    }
    cacheRemove(cacheKey);
    onFinish(border);
  };

  const signal = fix && SIGNAL[signalQuality(fix.accuracy)];
  const started = points.length > 0 || walking;
  const stats = [
    [t('time'), `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`],
    [t('distance'), `${Math.round(pathLengthM(points))} m`],
    [t('area'), formatArea(areaHa(points))],
  ];

  return (
    <div className="farm-card space-y-3 p-4">
      {signal && (
        <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ${signal.style}`}>
          <span className="flex items-end gap-0.5" aria-hidden>
            {[1, 2, 3].map((n) => (
              <span key={n} className={`w-1.5 rounded-sm bg-current ${n > signal.bars ? 'opacity-25' : ''}`} style={{ height: n * 5 }} />
            ))}
          </span>
          {t(signal.text)} (±{Math.round(fix.accuracy)} m)
        </div>
      )}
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
      {!walking && (
        <button
          type="button"
          onClick={() => {
            cacheRemove(cacheKey);
            onBack();
          }}
          className="w-full py-2 text-base font-semibold text-farm-muted"
        >
          {t('cancel')}
        </button>
      )}
    </div>
  );
}
