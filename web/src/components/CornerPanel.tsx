import React, { useEffect, useRef, useState } from 'react';
import { Flag, Hand, MapPin, Undo2 } from 'lucide-react';
import { cacheLoad, cacheRemove, cacheSave } from '../api';
import { areaHa, averageFix, closeCorners, distanceM, isUsable, type CornerFix, type GpsFix, type LatLng } from '../geo';
import { keepScreenOn } from '../gps';
import { useI18n } from '../i18n';
import { GpsSignal } from './GpsSignal';

const STAND_SECONDS = 5;
const GIVE_UP_SECONDS = 12;
const SAME_CORNER_M = 2;
const SMALLEST_HA = 0.002; // 20 square metres

/** The farmer stands still at each corner, then comes back to corner 1. More exact than walking, above all on small plots. */
export function CornerPanel({
  id,
  fix,
  onCorners,
  onFinish,
  onTapInstead,
  onBack,
}: {
  /** Names the unfinished work, so it survives the app closing */
  id: string;
  fix: GpsFix | null;
  onCorners: (points: LatLng[]) => void;
  onFinish: (border: LatLng[]) => void;
  onTapInstead: () => void;
  onBack: () => void;
}) {
  const { t, formatArea } = useI18n();
  const cacheKey = `corners_${id}`;
  const [corners, setCorners] = useState<CornerFix[]>(() => cacheLoad<CornerFix[]>(cacheKey) ?? []);
  const [standing, setStanding] = useState<'corner' | 'end' | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [hint, setHint] = useState('');
  const [offerTap, setOfferTap] = useState(false);
  const heard = useRef<GpsFix[]>([]);
  const askedToGoBack = useRef(false);

  const points = corners.map((c) => c.at);

  useEffect(() => {
    onCorners(points);
    if (corners.length) cacheSave(cacheKey, corners);
    else cacheRemove(cacheKey);
  }, [corners]);

  useEffect(() => {
    keepScreenOn(true);
    return () => keepScreenOn(false);
  }, []);

  useEffect(() => {
    if (standing && fix && isUsable(fix)) heard.current.push(fix);
  }, [fix]);

  useEffect(() => {
    if (!standing) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [standing]);

  useEffect(() => {
    if (!standing) return;
    const count = heard.current.length;
    if (seconds >= GIVE_UP_SECONDS && !count) {
      setStanding(null);
      setHint(t('tooWeakForGps'));
      setOfferTap(true);
    } else if ((seconds >= STAND_SECONDS && count >= 3) || seconds >= GIVE_UP_SECONDS) {
      setStanding(null);
      (standing === 'corner' ? addCorner : finish)(averageFix(heard.current));
    }
  }, [seconds, standing]);

  const stand = (what: 'corner' | 'end') => {
    heard.current = [];
    setHint('');
    setOfferTap(false);
    setSeconds(0);
    setStanding(what);
  };

  const addCorner = (corner: CornerFix) => {
    if (corners.length && distanceM(points[points.length - 1], corner.at) < SAME_CORNER_M) setHint(t('sameCorner'));
    else setCorners([...corners, corner]);
  };

  const finish = (end: CornerFix) => {
    const cameBack = distanceM(end.at, points[0]) <= distanceM(end.at, points[points.length - 1]);
    if (!cameBack && !askedToGoBack.current) {
      askedToGoBack.current = true; // asked once only: with weak GPS the farmer may already be there
      setHint(t('goBackToFirst'));
      return;
    }
    const border = cameBack ? closeCorners(corners, end) : points;
    if (areaHa(border) < SMALLEST_HA) {
      setHint(t('tooSmallForGps'));
      setOfferTap(true);
      return;
    }
    cacheRemove(cacheKey);
    onFinish(border);
  };

  const enough = corners.length >= 3;
  const ask = corners.length === 0 ? 'cornerFirst' : enough ? 'cornerOrEnd' : 'cornerNext';

  return (
    <div className="farm-card space-y-3 p-4">
      <GpsSignal fix={fix} />
      {standing ? (
        <p role="status" className="rounded-xl bg-amber-100 p-4 text-center text-xl font-extrabold text-amber-900">
          {t('standStill')} {Math.max(1, STAND_SECONDS - seconds)}
        </p>
      ) : (
        <>
          <p className="text-base">{hint || t(ask)}</p>
          {corners.length > 0 && (
            <div className="flex justify-between text-base font-bold">
              <span>{t('corners')}: {corners.length}</span>
              {enough && <span>{formatArea(areaHa(points))}</span>}
            </div>
          )}
          <button type="button" disabled={!fix} onClick={() => stand('corner')} className={`${enough ? 'farm-btn-secondary' : 'farm-btn-primary'} w-full`}>
            <MapPin className="h-5 w-5" /> {t('atCorner')} {corners.length + 1}
          </button>
          {enough && (
            <button type="button" disabled={!fix} onClick={() => stand('end')} className="farm-btn-primary w-full">
              <Flag className="h-5 w-5" /> {t('backAtFirst')}
            </button>
          )}
          {offerTap && (
            <button type="button" onClick={() => { cacheRemove(cacheKey); onTapInstead(); }} className="farm-btn-secondary w-full">
              <Hand className="h-5 w-5" /> {t('tapIt')}
            </button>
          )}
          <div className="flex gap-2">
            {corners.length > 0 && (
              <button type="button" onClick={() => setCorners(corners.slice(0, -1))} className="flex flex-1 items-center justify-center gap-2 py-2 text-base font-semibold text-farm-muted">
                <Undo2 className="h-5 w-5" /> {t('undo')}
              </button>
            )}
            <button type="button" onClick={() => { cacheRemove(cacheKey); onBack(); }} className="flex-1 py-2 text-base font-semibold text-farm-muted">
              {t('cancel')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
