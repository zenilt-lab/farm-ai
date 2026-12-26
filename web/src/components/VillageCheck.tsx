import React, { useEffect, useState } from 'react';
import { MapPinned } from 'lucide-react';
import type { LatLng } from '../geo';
import { useI18n } from '../i18n';
import { villagesNear } from '../places';

/** Names the nearest village, so that a farm marked in the wrong place is noticed at once */
export function VillageCheck({ at }: { at: LatLng }) {
  const { t } = useI18n();
  const [near, setNear] = useState<Awaited<ReturnType<typeof villagesNear>>>([]);
  useEffect(() => {
    let current = true;
    villagesNear(at, 15_000, 3)
      .then((found) => current && setNear(found))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [at[0], at[1]]);
  if (!near.length) return null;
  const km = (m: number) => `${(m / 1000).toFixed(1)} ${t('km')}`;
  return (
    <div className="flex gap-3 rounded-2xl bg-sky-50 p-3 text-base">
      <MapPinned className="h-6 w-6 shrink-0 text-sky-700" />
      <div>
        <div className="font-bold">{t('nearestVillage', { name: near[0].name, area: near[0].area, km: km(near[0].away) })}</div>
        {near.length > 1 && <div className="text-farm-muted">{t('alsoNear')}: {near.slice(1).map((v) => `${v.name} (${km(v.away)})`).join(', ')}</div>}
        <div>{t('villageWrong')}</div>
      </div>
    </div>
  );
}
