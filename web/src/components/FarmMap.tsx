import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Layers, LocateFixed, MapPinned } from 'lucide-react';
import type { GpsFix, LatLng } from '../geo';
import { useI18n } from '../i18n';
import { villagesNear } from '../places';
import type { Landmark, Plot } from '../types';

const PLACE_COLOR: Record<Landmark['kind'], string> = {
  well: '#0284C7', borewell: '#0369A1', tank: '#0D9488', shed: '#A16207', pump: '#4338CA', gate: '#334155',
  pond: '#0EA5E9', river: '#0EA5E9', canal: '#0EA5E9', water: '#0EA5E9',
};
const PLOT_COLORS = ['#F59E0B', '#06B6D4', '#EC4899', '#8B5CF6', '#F97316', '#14B8A6'];

// Most farms in India have no photo closer than level 18, so level 18 is enlarged beyond that.
const TILES = {
  photo: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: { attribution: 'Photo © Esri', maxNativeZoom: 18, maxZoom: 21 },
  },
  roads: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: { attribution: '© OpenStreetMap', maxNativeZoom: 19, maxZoom: 21 },
  },
};

// Names and roads over the photo. The free ones end at these levels, and closer they would only be big and blurred.
const NAMES = [
  { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', options: { maxNativeZoom: 15, maxZoom: 16, opacity: 0.8 } },
  { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', options: { maxNativeZoom: 16, maxZoom: 16 } },
];
const NAMES_ZOOM = 14; // a few kilometres: the villages and roads around are in view
const VILLAGES_WITHIN_M = 9000;
const VILLAGES = 14;

const NONE: never[] = []; // one shared array, so the map is not redrawn on every render

/** Text for map labels. Built as an element, so names are never read as HTML. */
function label(text: string) {
  const el = document.createElement('span');
  el.textContent = text;
  return el;
}

function dot(html: string, size: number, className = '') {
  return L.divIcon({ className, html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
}

export function FarmMap({
  center,
  fit,
  boundary = NONE,
  dimOutside,
  plots = NONE,
  places = NONE,
  numbered,
  draft,
  track = NONE,
  me,
  follow,
  overlayUrl,
  onTap,
  onDraftMove,
  onLocate,
  onUserPan,
  className = 'h-72',
}: {
  center: LatLng;
  /** Moves the view to these points whenever the array changes */
  fit?: LatLng[];
  boundary?: LatLng[];
  /** Darkens everything outside the farm, while a plot is being marked */
  dimOutside?: boolean;
  plots?: Plot[];
  places?: Landmark[];
  /** Writes 1, 2, 3 in the dots of the places */
  numbered?: boolean;
  /** Border being drawn now. Its corners can be dragged when onDraftMove is given. */
  draft?: LatLng[];
  track?: LatLng[];
  me?: GpsFix | null;
  follow?: boolean;
  overlayUrl?: string | null;
  onTap?: (pt: LatLng) => void;
  onDraftMove?: (index: number, pt: LatLng) => void;
  /** Without it there is no "where I am" button */
  onLocate?: () => void;
  onUserPan?: () => void;
  className?: string;
}) {
  const { t } = useI18n();
  const boxRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [view, setView] = useState<'photo' | 'roads'>('photo');
  const [wide, setWide] = useState(false);
  const handlers = useRef({ onTap, onDraftMove, onUserPan });
  handlers.current = { onTap, onDraftMove, onUserPan };

  useEffect(() => {
    const m = L.map(boxRef.current!, { center, zoom: 17, zoomControl: false, doubleClickZoom: false });
    m.attributionControl.setPrefix(false);
    L.control.zoom({ position: 'bottomleft' }).addTo(m);
    m.on('click', (e) => handlers.current.onTap?.([Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6))]));
    m.on('dragstart', () => handlers.current.onUserPan?.());
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(boxRef.current!);
    setMap(m);
    return () => {
      resize.disconnect();
      m.remove();
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const layer = L.tileLayer(TILES[view].url, TILES[view].options).addTo(map);
    const names = view === 'photo' ? NAMES.map((n) => L.tileLayer(n.url, n.options).addTo(map)) : [];
    return () => [layer, ...names].forEach((l) => l.remove());
  }, [map, view]);

  // Village names of our own list, which are sharp at every level and work without internet
  useEffect(() => {
    if (!map || view !== 'photo') return;
    const group = L.layerGroup().addTo(map);
    let round = 0;
    const show = async () => {
      const mine = ++round;
      setWide(map.getZoom() <= NAMES_ZOOM + 0.5);
      const { lat, lng } = map.getCenter();
      const villages = map.getZoom() < 12 ? [] : await villagesNear([lat, lng], VILLAGES_WITHIN_M, VILLAGES).catch(() => []);
      if (mine !== round) return;
      group.clearLayers();
      villages.forEach((v) => {
        const text = label(v.name);
        text.className = 'village-name';
        L.marker(v.at, { icon: L.divIcon({ className: '', html: text, iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(group);
      });
    };
    void show();
    map.on('moveend', show);
    return () => {
      round = -1;
      map.off('moveend', show);
      group.remove();
    };
  }, [map, view]);

  useEffect(() => {
    if (!map || !fit?.length) return;
    if (fit.length > 2) map.fitBounds(L.latLngBounds(fit), { padding: [30, 30], maxZoom: 19, animate: false }); // a moving map breaks when the page is left
    else map.setView(fit[0], 18, { animate: false });
  }, [map, fit]);

  const canDrag = !!onDraftMove;

  useEffect(() => {
    if (!map || !me || !follow) return;
    const here: LatLng = [me.lat, me.lng];
    if (draft && !canDrag) map.fitBounds(L.latLngBounds([...draft, here]), { padding: [50, 50], maxZoom: 20 });
    else map.panTo(here);
  }, [map, me, follow, draft, canDrag]);

  // The saved farm
  useEffect(() => {
    if (!map) return;
    const group = L.layerGroup().addTo(map);
    if (boundary.length >= 3) {
      const farm = L.polygon(boundary, { color: '#22C55E', weight: 4, fillOpacity: 0.08, interactive: false }).addTo(group);
      if (dimOutside) {
        const around = farm.getBounds().pad(20);
        const box = [around.getSouthWest(), around.getNorthWest(), around.getNorthEast(), around.getSouthEast()];
        L.polygon([box, boundary.map(([lat, lng]) => L.latLng(lat, lng))], { stroke: false, fillColor: '#000', fillOpacity: 0.55, interactive: false }).addTo(group);
      }
      if (overlayUrl) L.imageOverlay(overlayUrl, farm.getBounds(), { opacity: 0.48 }).addTo(group);
    }
    plots.forEach((p, i) => {
      if (p.boundary_geojson.length < 3) return;
      const color = PLOT_COLORS[i % PLOT_COLORS.length];
      L.polygon(p.boundary_geojson, { color, weight: 3, fillOpacity: 0.25, interactive: false })
        .bindTooltip(label(p.name), { permanent: true, direction: 'center', className: 'plot-label' })
        .addTo(group);
    });
    places.forEach((place, i) => {
      L.marker([place.latitude, place.longitude], {
        interactive: !canDrag, // while drawing, a tap on a well must still set a corner
        icon: numbered
          ? dot(`<div class="place-dot numbered" style="background:${PLACE_COLOR[place.kind]}">${i + 1}</div>`, 28)
          : dot(`<div class="place-dot" style="background:${PLACE_COLOR[place.kind]}"></div>`, 18),
      })
        .bindTooltip(label(place.label), { direction: 'top', offset: [0, -8] })
        .addTo(group);
    });
    return () => void group.remove();
  }, [map, boundary, dimOutside, plots, places, numbered, overlayUrl, canDrag]);

  // The border being drawn
  useEffect(() => {
    if (!map || !draft?.length) return;
    const group = L.layerGroup().addTo(map);
    const line = L.polygon(draft, { color: '#FACC15', weight: 4, fillOpacity: 0.25, interactive: false }).addTo(group);
    draft.forEach((pt, i) => {
      const pin = L.marker(pt, { draggable: canDrag, interactive: canDrag, icon: dot(`<div class="corner-dot">${i + 1}</div>`, 34, 'corner-pin') });
      pin.on('drag', () => line.setLatLngs(draft.map((p, j) => (j === i ? pin.getLatLng() : p))));
      pin.on('dragend', () => {
        const { lat, lng } = pin.getLatLng();
        handlers.current.onDraftMove?.(i, [Number(lat.toFixed(6)), Number(lng.toFixed(6))]);
      });
      pin.addTo(group);
    });
    return () => void group.remove();
  }, [map, draft, canDrag]);

  // The walk, and where the farmer is standing now
  useEffect(() => {
    if (!map || track.length < 2) return;
    const line = L.polyline(track, { color: '#F97316', weight: 6, interactive: false }).addTo(map);
    return () => void line.remove();
  }, [map, track]);

  useEffect(() => {
    if (!map || !me) return;
    const group = L.layerGroup().addTo(map);
    L.circle([me.lat, me.lng], { radius: me.accuracy, color: '#2563EB', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(group);
    L.marker([me.lat, me.lng], { icon: dot('<div class="me-dot"></div>', 20), interactive: false }).addTo(group);
    return () => void group.remove();
  }, [map, me]);

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-farm-border shadow-soft ${className}`}>
      {/* Leaflet adds its own classes here, so this className must never change */}
      <div ref={boxRef} className="h-full w-full" />
      <button
        type="button"
        onClick={() => setView(view === 'photo' ? 'roads' : 'photo')}
        className="absolute right-3 top-3 z-[400] flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-sm font-semibold shadow"
      >
        <Layers className="h-4 w-4" /> {t(view === 'photo' ? 'viewMap' : 'viewPhoto')}
      </button>
      <button
        type="button"
        onClick={() => {
          onUserPan?.();
          const shape = boundary.length > 2 ? boundary : draft?.length ? draft : null;
          if (!wide) map?.setZoom(NAMES_ZOOM, { animate: false });
          else if (shape && shape.length > 2) map?.fitBounds(L.latLngBounds(shape), { padding: [30, 30], maxZoom: 19, animate: false });
          else map?.setZoom(17, { animate: false });
        }}
        className="absolute left-3 top-3 z-[400] flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-sm font-semibold shadow"
      >
        <MapPinned className="h-4 w-4" /> {t(wide ? 'closeUp' : 'namesAround')}
      </button>
      {onLocate && (
        <button
          type="button"
          onClick={onLocate}
          aria-label={t('myLocation')}
          className={`absolute bottom-7 right-3 z-[400] flex h-14 w-14 items-center justify-center rounded-full shadow-float ${
            follow ? 'bg-blue-600 text-white' : 'bg-white text-blue-600'
          }`}
        >
          <LocateFixed className="h-7 w-7" />
        </button>
      )}
    </div>
  );
}
