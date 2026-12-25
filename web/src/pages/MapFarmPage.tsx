import React, { useEffect, useRef, useState } from 'react';
import { Footprints, MapPin, Plus, Search, Square, Trash2, Undo2, Upload } from 'lucide-react';
import { api, getAssetUrl } from '../api';
import { FarmMap, type MapMode } from '../components/FarmMap';
import { PageReveal } from '../components/MotionPrimitives';
import { SectionHeader } from '../components/ui';
import { useI18n } from '../i18n';
import type { Farm, Landmark } from '../types';

export function MapFarmPage({
  farm,
  onFarmUpdated,
}: {
  farm: Farm | null;
  onFarmUpdated: (f: Farm) => void;
}) {
  const { formatArea } = useI18n();
  const [center, setCenter] = useState<[number, number]>(
    farm ? [farm.latitude, farm.longitude] : [21.9638, 70.8004]
  );
  const [boundary, setBoundary] = useState<[number, number][]>(farm?.boundary_geojson || []);
  const [mode, setMode] = useState<MapMode>('view');
  const [searchText, setSearchText] = useState('');
  const [farmName, setFarmName] = useState(farm?.name || 'My Farm');
  const [village, setVillage] = useState(farm?.village || '');
  const [soilType, setSoilType] = useState(farm?.soil_type || 'black_cotton');
  const [waterSource, setWaterSource] = useState(farm?.water_source || 'borewell');
  const [waterAvail, setWaterAvail] = useState(farm?.water_availability || 'medium');

  // GPS Walking (Strava-style)
  const [walking, setWalking] = useState(false);
  const [walkTrack, setWalkTrack] = useState<[number, number][]>([]);
  const watchIdRef = useRef<number | null>(null);

  // Plot creation
  const [plotName, setPlotName] = useState('');
  const [plotMethod, setPlotMethod] = useState('drip');

  // Landmark creation
  const [lmKind, setLmKind] = useState<Landmark['kind']>('well');
  const [lmLabel, setLmLabel] = useState('Main Well');

  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (farm) {
      setCenter([farm.latitude, farm.longitude]);
      setBoundary(farm.boundary_geojson || []);
      setFarmName(farm.name);
      setVillage(farm.village);
      setSoilType(farm.soil_type);
      setWaterSource(farm.water_source);
      setWaterAvail(farm.water_availability);
    }
  }, [farm?.id]);

  // Free OpenStreetMap Nominatim village search (budget-friendly auto lookup!)
  const handleSearch = async () => {
    if (!searchText.trim()) return;
    setMsg('Searching location...');
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(
        searchText + ', India'
      )}`;
      const res = await fetch(url);
      const rows = await res.json();
      if (rows?.[0]) {
        const lat = Number(rows[0].lat);
        const lon = Number(rows[0].lon);
        setCenter([lat, lon]);
        setVillage(searchText.trim());
        setMsg(`Found: ${rows[0].display_name.slice(0, 70)}`);
      } else {
        setMsg('Village not found — try district name or pan the map manually.');
      }
    } catch {
      setMsg('Location search unavailable offline — pan the satellite map or use GPS.');
    }
  };

  // Use current device GPS
  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setMsg('GPS unavailable on this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCenter([pos.coords.latitude, pos.coords.longitude]);
        setMsg(`Centered to your GPS (±${Math.round(pos.coords.accuracy)} m).`);
      },
      () => setMsg('Please allow Location permission to center on your field.'),
      { enableHighAccuracy: true }
    );
  };

  // Strava-style GPS Walking Boundary Capture
  const toggleWalk = () => {
    if (walking) {
      if (watchIdRef.current != null) navigator.geolocation.clearWatch(watchIdRef.current);
      setWalking(false);
      if (walkTrack.length >= 3) {
        setBoundary(walkTrack);
        setMsg(`Walk captured (${walkTrack.length} points)! Tap Save Boundary below.`);
      } else {
        setMsg('Walk stopped (need at least 3 GPS points to form a boundary).');
      }
      return;
    }
    if (!navigator.geolocation) {
      setMsg('GPS walk requires location hardware / permission.');
      return;
    }
    setWalkTrack([]);
    setWalking(true);
    setMsg('Walking mode ON — walk along your field edge and tap Stop when done.');
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const pt: [number, number] = [
          Number(pos.coords.latitude.toFixed(6)),
          Number(pos.coords.longitude.toFixed(6)),
        ];
        setCenter(pt);
        setWalkTrack((prev) => [...prev, pt]);
      },
      () => {
        setWalking(false);
        setMsg('GPS signal lost. You can also tap corners manually on the satellite map.');
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
    );
  };

  const saveFarm = async () => {
    setBusy(true);
    setMsg('');
    try {
      let updated: Farm;
      if (farm) {
        updated = await api.patch<Farm>(`/farms/${farm.id}`, {
          name: farmName,
          village,
          boundary_geojson: boundary,
          mapping_method: walking ? 'gps_walk' : mode === 'draw_boundary' ? 'manual' : farm.mapping_method,
          soil_type: soilType,
          water_source: waterSource,
          water_availability: waterAvail,
        });
      } else {
        updated = await api.post<Farm>('/farms', {
          name: farmName || 'My Farm',
          village,
          latitude: center[0],
          longitude: center[1],
          boundary_geojson: boundary,
          mapping_method: 'manual',
          soil_type: soilType,
          water_source: waterSource,
          water_availability: waterAvail,
        });
      }
      setMode('view');
      onFarmUpdated(updated);
      setMsg(`Saved! Total area: ${formatArea(updated.area_ha)} · Perimeter: ${updated.perimeter_m} m`);
    } catch (e: any) {
      setMsg(e?.message || 'Save failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleLandPlanUpload = async (file: File) => {
    if (!farm) return;
    const fd = new FormData();
    fd.append('file', file);
    const updated = await api.post<Farm>(`/farms/${farm.id}/land-plan`, fd);
    onFarmUpdated(updated);
    setMsg('Uploaded land map overlay! Shown semi-transparently over your farm boundary.');
  };

  const handleAddLandmarkAt = async (pt: [number, number]) => {
    if (!farm) {
      setMsg('Save your farm first before dropping markers.');
      return;
    }
    try {
      await api.post(`/farms/${farm.id}/landmarks`, {
        kind: lmKind,
        label: lmLabel || lmKind.toUpperCase(),
        latitude: pt[0],
        longitude: pt[1],
      });
      const updated = await api.get<Farm>(`/farms/${farm.id}`);
      onFarmUpdated(updated);
      setMode('view');
      setMsg(`Added ${lmLabel} marker on the map.`);
    } catch (e: any) {
      setMsg(e?.message || 'Could not add marker.');
    }
  };

  const handleAddPlot = async () => {
    if (!farm || !plotName.trim()) return;
    await api.post(`/farms/${farm.id}/plots`, {
      name: plotName.trim(),
      farming_method: plotMethod,
      boundary_geojson: [],
    });
    const updated = await api.get<Farm>(`/farms/${farm.id}`);
    onFarmUpdated(updated);
    setPlotName('');
    setMsg('Plot added with selected farming method.');
  };

  const handleDeleteLandmark = async (id: number) => {
    if (!farm) return;
    await api.del(`/farms/${farm.id}/landmarks/${id}`);
    onFarmUpdated(await api.get<Farm>(`/farms/${farm.id}`));
  };

  return (
    <PageReveal className="space-y-4">
      <SectionHeader
        title="Farm Mapping"
        subtitle="Free Esri satellite + GPS walking + Manual corners + Land plan upload"
      />

      {/* Village Search (Free OSM Nominatim) */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void handleSearch()}
            placeholder="Search village (e.g. Gondal, Anand)"
            className="farm-input pl-9"
          />
        </div>
        <button type="button" onClick={() => void handleSearch()} className="farm-btn-secondary px-3">
          Find
        </button>
        <button type="button" onClick={useMyLocation} aria-label="My GPS" className="farm-btn-secondary px-3">
          <MapPin className="h-4 w-4 text-farm-primary" />
        </button>
      </div>

      {/* Interactive Satellite Map */}
      <FarmMap
        center={center}
        boundary={boundary}
        plots={farm?.plots || []}
        landmarks={farm?.landmarks || []}
        mode={mode}
        walkTrack={walkTrack}
        overlayUrl={farm?.land_plan_photo_url ? getAssetUrl(farm.land_plan_photo_url) : null}
        onAddPoint={(pt) => setBoundary((b) => [...b, pt])}
        onMapClickForLandmark={(pt) => void handleAddLandmarkAt(pt)}
        heightClass="h-72"
      />

      {/* Mapping Mode Controls */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setMode(mode === 'draw_boundary' ? 'view' : 'draw_boundary')}
          className={mode === 'draw_boundary' ? 'farm-btn-primary text-xs' : 'farm-btn-secondary text-xs'}
        >
          {mode === 'draw_boundary' ? 'Finish Tapping' : 'Draw Boundary'}
        </button>
        <button
          type="button"
          onClick={toggleWalk}
          className={walking ? 'farm-btn-accent text-xs' : 'farm-btn-secondary text-xs'}
        >
          {walking ? <Square className="h-4 w-4" /> : <Footprints className="h-4 w-4" />}
          {walking ? `Stop Walk (${walkTrack.length})` : 'GPS Walk (Strava)'}
        </button>
        <button
          type="button"
          onClick={() => setBoundary((b) => b.slice(0, -1))}
          className="farm-btn-secondary text-xs"
        >
          <Undo2 className="h-4 w-4" /> Undo Corner
        </button>
        <label className="farm-btn-secondary text-xs cursor-pointer">
          <Upload className="h-4 w-4" /> Upload Land Plan
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && void handleLandPlanUpload(e.target.files[0])}
          />
        </label>
      </div>

      {msg && (
        <div className="rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-xs font-medium text-farm-primary-dark">
          {msg}
        </div>
      )}

      {/* Farm Details & Save */}
      <div className="farm-card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold">Farm Details & Water Profile</h3>
          {farm && <span className="text-xs font-bold text-farm-primary">{formatArea(farm.area_ha)}</span>}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <input value={farmName} onChange={(e) => setFarmName(e.target.value)} placeholder="Farm Name" className="farm-input" />
          <input value={village} onChange={(e) => setVillage(e.target.value)} placeholder="Village" className="farm-input" />
          <select value={soilType} onChange={(e) => setSoilType(e.target.value)} className="farm-input text-sm">
            <option value="black_cotton">Black Cotton Soil</option>
            <option value="loamy">Loamy Soil</option>
            <option value="clay_loam">Clay Loam</option>
            <option value="sandy_loam">Sandy Loam</option>
            <option value="alluvial">Alluvial Soil</option>
            <option value="red_soil">Red Soil</option>
          </select>
          <select value={waterSource} onChange={(e) => setWaterSource(e.target.value)} className="farm-input text-sm">
            <option value="borewell">Borewell</option>
            <option value="open_well">Open Well</option>
            <option value="canal">Canal</option>
            <option value="farm_pond">Farm Pond</option>
            <option value="rainfed">Rainfed only</option>
          </select>
          <select value={waterAvail} onChange={(e) => setWaterAvail(e.target.value)} className="farm-input text-sm col-span-2">
            <option value="low">Water Availability: Low</option>
            <option value="medium">Water Availability: Medium</option>
            <option value="high">Water Availability: High</option>
          </select>
        </div>
        <button type="button" onClick={() => void saveFarm()} disabled={busy} className="farm-btn-primary w-full">
          {busy ? 'Saving...' : 'Save Farm & Boundary'}
        </button>
      </div>

      {/* Landmarks: Wells, Tanks, Sheds */}
      {farm && (
        <div className="farm-card space-y-3 p-4">
          <h3 className="text-sm font-bold">Wells, Tanks & Sheds</h3>
          <div className="flex gap-2">
            <select value={lmKind} onChange={(e) => setLmKind(e.target.value as Landmark['kind'])} className="farm-input w-32 text-xs">
              <option value="well">Well</option>
              <option value="borewell">Borewell</option>
              <option value="tank">Tank</option>
              <option value="shed">Shed</option>
              <option value="pump">Pump</option>
              <option value="gate">Gate</option>
            </select>
            <input value={lmLabel} onChange={(e) => setLmLabel(e.target.value)} placeholder="Label" className="farm-input flex-1 text-xs" />
            <button
              type="button"
              onClick={() => setMode(mode === 'landmark' ? 'view' : 'landmark')}
              className={mode === 'landmark' ? 'farm-btn-accent px-3 text-xs' : 'farm-btn-secondary px-3 text-xs'}
            >
              {mode === 'landmark' ? 'Cancel' : 'Tap Map'}
            </button>
          </div>
          <div className="space-y-1.5">
            {farm.landmarks.map((lm) => (
              <div key={lm.id} className="flex items-center justify-between rounded-xl bg-farm-bg px-3 py-2 text-xs">
                <div>
                  <span className="font-bold">{lm.label}</span>{' '}
                  <span className="uppercase text-[10px] text-farm-muted">({lm.kind})</span>
                </div>
                <button type="button" onClick={() => void handleDeleteLandmark(lm.id)} className="text-red-500 p-1">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Split Plots & Farming Method */}
      {farm && (
        <div className="farm-card space-y-3 p-4">
          <h3 className="text-sm font-bold">Plots & Farming Method</h3>
          <div className="flex gap-2">
            <input value={plotName} onChange={(e) => setPlotName(e.target.value)} placeholder="Plot name (e.g. Plot C)" className="farm-input flex-1 text-xs" />
            <select value={plotMethod} onChange={(e) => setPlotMethod(e.target.value)} className="farm-input w-32 text-xs">
              <option value="drip">Drip</option>
              <option value="organic">Organic</option>
              <option value="natural">Natural</option>
              <option value="sprinkler">Sprinkler</option>
              <option value="flood">Flood</option>
              <option value="polyhouse">Polyhouse</option>
            </select>
            <button type="button" onClick={() => void handleAddPlot()} className="farm-btn-primary px-3">
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {farm.plots.map((p) => (
              <div key={p.id} className="rounded-xl border border-farm-border bg-farm-bg p-2.5">
                <div className="text-xs font-bold">{p.name}</div>
                <div className="text-[11px] text-farm-muted">
                  {formatArea(p.area_ha)} · <span className="capitalize font-semibold text-farm-primary">{p.farming_method}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </PageReveal>
  );
}
