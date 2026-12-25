import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type { Landmark, Plot } from '../types';

export type MapMode = 'view' | 'draw_boundary' | 'landmark';

const LANDMARK_META: Record<string, { color: string; short: string }> = {
  well: { color: '#0284C7', short: 'W' },
  borewell: { color: '#0369A1', short: 'BW' },
  tank: { color: '#0D9488', short: 'T' },
  shed: { color: '#A16207', short: 'S' },
  pump: { color: '#4338CA', short: 'P' },
  gate: { color: '#334155', short: 'G' },
};

export function FarmMap({
  center,
  boundary,
  plots = [],
  landmarks = [],
  mode = 'view',
  walkTrack = [],
  overlayUrl,
  onAddPoint,
  onMapClickForLandmark,
  heightClass = 'h-80',
}: {
  center: [number, number];
  boundary: [number, number][];
  plots?: Plot[];
  landmarks?: Landmark[];
  mode?: MapMode;
  walkTrack?: [number, number][];
  overlayUrl?: string | null;
  onAddPoint?: (pt: [number, number]) => void;
  onMapClickForLandmark?: (pt: [number, number]) => void;
  heightClass?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<L.LayerGroup | null>(null);
  const [layerType, setLayerType] = useState<'satellite' | 'street'>('satellite');
  const tileRef = useRef<L.TileLayer | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center,
      zoom: 17,
      zoomControl: true,
    });
    tileRef.current = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Imagery © Esri (free tier)',
        maxZoom: 19,
      }
    ).addTo(map);
    layersRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch tile layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) map.removeLayer(tileRef.current);
    tileRef.current =
      layerType === 'satellite'
        ? L.tileLayer(
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            { attribution: 'Imagery © Esri', maxZoom: 19 }
          ).addTo(map)
        : L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '© OpenStreetMap',
            maxZoom: 19,
          }).addTo(map);
  }, [layerType]);

  // Center updates
  useEffect(() => {
    if (mapRef.current) {
      mapRef.current.setView(center, Math.max(mapRef.current.getZoom(), 16), { animate: true });
    }
  }, [center[0], center[1]]);

  // Click handler updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onClick = (e: L.LeafletMouseEvent) => {
      const pt: [number, number] = [Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6))];
      if (mode === 'draw_boundary' && onAddPoint) onAddPoint(pt);
      if (mode === 'landmark' && onMapClickForLandmark) onMapClickForLandmark(pt);
    };
    map.on('click', onClick);
    return () => {
      map.off('click', onClick);
    };
  }, [mode, onAddPoint, onMapClickForLandmark]);

  // Render polygons, plots, GPS track, landmarks
  useEffect(() => {
    const group = layersRef.current;
    const map = mapRef.current;
    if (!group || !map) return;
    group.clearLayers();

    if (boundary.length >= 3) {
      const poly = L.polygon(boundary, {
        color: '#22C55E',
        weight: 3,
        fillColor: '#22C55E',
        fillOpacity: 0.18,
      }).addTo(group);

      if (overlayUrl) {
        L.imageOverlay(overlayUrl, poly.getBounds(), { opacity: 0.48 }).addTo(group);
      }
    }

    // Draw corner pins when drawing boundary
    if (boundary.length > 0 && (mode === 'draw_boundary' || boundary.length < 3)) {
      boundary.forEach((pt, idx) => {
        L.circleMarker(pt, {
          radius: 7,
          color: '#FFFFFF',
          weight: 2,
          fillColor: '#15803D',
          fillOpacity: 1,
        })
          .bindTooltip(`${idx + 1}`, { permanent: true, direction: 'top', offset: [0, -6] })
          .addTo(group);
      });
      if (boundary.length === 2) {
        L.polyline(boundary, { color: '#22C55E', dashArray: '6,6', weight: 3 }).addTo(group);
      }
    }

    // Plots
    plots.forEach((p, i) => {
      if (p.boundary_geojson.length >= 3) {
        const col = i % 2 === 0 ? '#F59E0B' : '#06B6D4';
        L.polygon(p.boundary_geojson, {
          color: col,
          weight: 2,
          dashArray: '5,4',
          fillColor: col,
          fillOpacity: 0.14,
        })
          .bindPopup(`<b>${p.name}</b><br/>Method: ${p.farming_method}`)
          .addTo(group);
      }
    });

    // GPS walk path (Strava-style)
    if (walkTrack.length >= 2) {
      L.polyline(walkTrack, { color: '#F97316', weight: 4, opacity: 0.9 }).addTo(group);
    }

    // Landmarks (well, borewell, tank, shed)
    landmarks.forEach((lm) => {
      const m = LANDMARK_META[lm.kind] || { color: '#15803D', short: 'L' };
      const icon = L.divIcon({
        className: 'custom-lm-icon',
        html: `<div style="background:${m.color};color:#fff;border:2px solid #fff;border-radius:9999px;width:28px;height:28px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:10px;box-shadow:0 3px 10px rgba(0,0,0,0.35)">${m.short}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([lm.latitude, lm.longitude], { icon })
        .bindPopup(`<b>${lm.label}</b><br/>${lm.kind.toUpperCase()}${lm.notes ? `<br/>${lm.notes}` : ''}`)
        .addTo(group);
    });
  }, [boundary, plots, landmarks, mode, walkTrack, overlayUrl]);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-farm-border shadow-soft">
      <div ref={containerRef} className={`${heightClass} w-full`} />
      <div className="absolute right-2.5 top-2.5 z-[400] flex gap-1 rounded-full bg-white/95 p-1 shadow">
        <button
          type="button"
          onClick={() => setLayerType('satellite')}
          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            layerType === 'satellite' ? 'bg-farm-primary text-white' : 'text-farm-primary-dark'
          }`}
        >
          Satellite
        </button>
        <button
          type="button"
          onClick={() => setLayerType('street')}
          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            layerType === 'street' ? 'bg-farm-primary text-white' : 'text-farm-primary-dark'
          }`}
        >
          Map
        </button>
      </div>
      {mode !== 'view' && (
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 z-[400] rounded-xl bg-farm-primary-dark/90 px-3 py-2 text-center text-xs font-semibold text-white shadow">
          {mode === 'draw_boundary'
            ? 'Tap corners around your field to draw the boundary'
            : 'Tap on the map to drop your Well / Tank / Shed marker'}
        </div>
      )}
    </div>
  );
}
