import React, { useEffect, useRef, useState } from 'react';
import type { Tap, World, WorldFarm, WorldPlot, WorldSky } from '../farm3d/world';
import type { Cheer } from './FarmScene';

/** The 3D farm. The simple picture (children) stays until the first 3D picture is ready. */
export function Farm3D({
  farm,
  plots,
  sky,
  free,
  talking,
  cheer,
  onTap,
  onSlow,
  onFail,
  children,
}: {
  farm: WorldFarm;
  plots: WorldPlot[];
  sky: WorldSky;
  free: boolean;
  talking: number | 'farmer' | null;
  cheer: Cheer;
  onTap: (tap: Tap, xPercent: number) => void;
  onSlow: () => void;
  onFail: () => void;
  children: React.ReactNode;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [world, setWorld] = useState<World | null>(null);
  const latest = useRef({ onTap, onSlow, onFail });
  latest.current = { onTap, onSlow, onFail };
  const [photo, setPhoto] = useState(false);
  const land = JSON.stringify(farm);

  useEffect(() => {
    let made: World | null = null;
    let gone = false;
    import('../farm3d/world') // loaded only here, so the rest of the app stays light
      .then(({ createWorld }) => {
        if (gone || !holder.current) return;
        made = createWorld(holder.current, farm, {
          tap: (tap, x) => latest.current.onTap(tap, x),
          photo: () => setPhoto(true),
          slow: () => latest.current.onSlow(),
          fail: () => latest.current.onFail(),
        });
        setWorld(made);
      })
      .catch((e) => {
        console.warn('No 3D on this phone', e);
        if (!gone) latest.current.onFail();
      });
    return () => {
      gone = true;
      made?.dispose();
      setWorld(null);
      setPhoto(false);
    };
  }, [land]);

  useEffect(() => world?.setPlots(plots), [world, plots]);
  useEffect(() => world?.setSky(sky), [world, sky]);
  useEffect(() => world?.setFree(free), [world, free]);
  useEffect(() => world?.setTalking(talking), [world, talking]);
  useEffect(() => {
    if (cheer) world?.cheer(cheer);
  }, [world, cheer]);

  return (
    <>
      {!world && children}
      <div ref={holder} data-farm3d={world ? 'ready' : 'loading'} data-photo={photo} className="absolute inset-0" />
      {photo && <span className={`pointer-events-none absolute right-2 rounded ${free ? 'top-24' : 'top-2'} bg-black/40 px-1.5 text-[11px] text-white`}>Photo © Esri</span>}
    </>
  );
}
