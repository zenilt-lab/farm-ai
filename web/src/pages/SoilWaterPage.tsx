import React, { useEffect, useState } from 'react';
import { Camera, CloudRain, Droplets, FlaskConical, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { DataBadge, EmptyState, SectionHeader } from '../components/ui';
import { PageReveal } from '../components/MotionPrimitives';
import type { EnvSnapshot, Farm, SoilTest } from '../types';

export function SoilWaterPage({
  farm,
  onFarmUpdated,
}: {
  farm: Farm | null;
  onFarmUpdated: (f: Farm) => void;
}) {
  const [tests, setTests] = useState<SoilTest[]>([]);
  const [env, setEnv] = useState<EnvSnapshot | null>(
    farm?.env_snapshot && (farm.env_snapshot as any).forecast_5d ? (farm.env_snapshot as EnvSnapshot) : null
  );
  const [ph, setPh] = useState('7.1');
  const [n, setN] = useState('240');
  const [p, setP] = useState('19');
  const [k, setK] = useState('220');
  const [oc, setOc] = useState('0.58');
  const [texture, setTexture] = useState(farm?.soil_type || 'black_cotton');
  const [note, setNote] = useState('');
  const [scanMsg, setScanMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAll = async (refreshWeather = false) => {
    if (!farm) return;
    const [soilRows, envData] = await Promise.all([
      api.get<SoilTest[]>(`/farms/${farm.id}/soil-tests`),
      api.get<EnvSnapshot>(`/farms/${farm.id}/environment${refreshWeather ? '?refresh=true' : ''}`),
    ]);
    setTests(soilRows);
    setEnv(envData);
    if (refreshWeather) {
      onFarmUpdated(await api.get<Farm>(`/farms/${farm.id}`));
    }
  };

  useEffect(() => {
    void loadAll(false);
  }, [farm?.id]);

  if (!farm) {
    return (
      <EmptyState
        icon={<FlaskConical className="h-7 w-7" />}
        title="Map your farm first"
        body="We need your farm location to fetch live weather and link your Soil Health Card."
      />
    );
  }

  const handleScanCard = async (file: File) => {
    setBusy(true);
    setScanMsg('Reading Soil Health Card...');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post<any>(`/farms/${farm.id}/soil-tests/scan-card`, fd);
      const v = res.values;
      if (v.ph != null) setPh(String(v.ph));
      if (v.nitrogen_kg_ha != null) setN(String(v.nitrogen_kg_ha));
      if (v.phosphorus_kg_ha != null) setP(String(v.phosphorus_kg_ha));
      if (v.potassium_kg_ha != null) setK(String(v.potassium_kg_ha));
      if (v.organic_carbon != null) setOc(String(v.organic_carbon));
      if (v.soil_texture) setTexture(v.soil_texture);
      setScanMsg(`[${res.data_label}] ${res.note}`);
    } catch (e: any) {
      setScanMsg(e?.message || 'Could not scan card — enter values manually below.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSoil = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/farms/${farm.id}/soil-tests`, {
        source: scanMsg.includes('LIVE_AI') ? 'soil_health_card' : 'manual',
        ph: Number(ph),
        nitrogen_kg_ha: Number(n),
        phosphorus_kg_ha: Number(p),
        potassium_kg_ha: Number(k),
        organic_carbon: Number(oc) || null,
        soil_texture: texture,
        notes: note,
      });
      setNote('');
      setScanMsg('Soil Health Card saved! Crop recommendations & fertilizer bags now use these values.');
      await loadAll(false);
    } catch (err: any) {
      setScanMsg(err?.message || 'Invalid values — check range.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageReveal className="space-y-4">
      <SectionHeader
        title="Soil & Water Info"
        subtitle="Soil Health Card results + live weather & source timestamps"
        badge={
          <button
            type="button"
            onClick={() => void loadAll(true)}
            className="inline-flex items-center gap-1 rounded-full border border-farm-border bg-white px-3 py-1 text-xs font-semibold text-farm-primary"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Weather
          </button>
        }
      />

      {/* Weather & Water Source Card */}
      {env && (
        <div className="farm-card space-y-3 p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-sm font-bold flex items-center gap-1.5">
                <CloudRain className="h-4 w-4 text-sky-600" /> 5-Day Forecast & ET₀
              </div>
              <div className="text-[11px] text-farm-muted">
                Source: {env.source}
              </div>
              <div className="text-[10px] text-slate-400">
                Updated: {new Date(env.fetched_at).toLocaleString()} · Elev: {env.elevation_m ?? '—'} m
              </div>
            </div>
            <DataBadge
              kind={env.data_label === 'LIVE' ? 'live' : 'simulated'}
              label={env.data_label}
            />
          </div>

          <div className="grid grid-cols-5 gap-1.5 text-center">
            {env.forecast_5d.map((d) => (
              <div key={d.date} className="rounded-xl bg-farm-bg border border-farm-border p-2">
                <div className="text-[10px] font-semibold text-farm-muted">{d.date.slice(5)}</div>
                <div className="mt-1 text-xs font-bold text-farm-primary-dark">{Math.round(d.temp_max_c ?? 0)}°</div>
                <div className="text-[10px] text-sky-700 font-medium">{d.rain_mm}mm</div>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-sky-50 border border-sky-200 px-3 py-2 text-[11px] text-sky-900 flex gap-2">
            <Droplets className="h-4 w-4 shrink-0 text-sky-600 mt-0.5" />
            <span>{env.water_table_hint}</span>
          </div>
        </div>
      )}

      {/* Soil Health Card Scanner & Entry */}
      <form onSubmit={handleSaveSoil} className="farm-card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold">Add Soil Health Card</h3>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-farm-accent px-3 py-1.5 text-xs font-bold text-white">
            <Camera className="h-3.5 w-3.5" /> Scan Card
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && void handleScanCard(e.target.files[0])}
            />
          </label>
        </div>

        {scanMsg && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {scanMsg}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-farm-muted">Soil pH (3.5–10.5)</label>
            <input type="number" step="0.1" min="3.5" max="10.5" required value={ph} onChange={(e) => setPh(e.target.value)} className="farm-input" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-farm-muted">Organic Carbon %</label>
            <input type="number" step="0.01" min="0" max="5" value={oc} onChange={(e) => setOc(e.target.value)} className="farm-input" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-farm-muted">Nitrogen N (kg/ha)</label>
            <input type="number" step="1" min="0" max="1200" required value={n} onChange={(e) => setN(e.target.value)} className="farm-input" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-farm-muted">Phosphorus P (kg/ha)</label>
            <input type="number" step="0.5" min="0" max="500" required value={p} onChange={(e) => setP(e.target.value)} className="farm-input" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-farm-muted">Potassium K (kg/ha)</label>
            <input type="number" step="1" min="0" max="1500" required value={k} onChange={(e) => setK(e.target.value)} className="farm-input" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-farm-muted">Soil Texture</label>
            <select value={texture} onChange={(e) => setTexture(e.target.value)} className="farm-input text-sm">
              <option value="black_cotton">Black Cotton</option>
              <option value="loamy">Loamy</option>
              <option value="clay_loam">Clay Loam</option>
              <option value="sandy_loam">Sandy Loam</option>
              <option value="alluvial">Alluvial</option>
            </select>
          </div>
        </div>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Lab name or card number (optional)" className="farm-input text-xs" />
        <button type="submit" disabled={busy} className="farm-btn-primary w-full">
          Save Soil Test Result
        </button>
      </form>

      {/* History */}
      {tests.length > 0 && (
        <div className="farm-card p-4 space-y-2">
          <h3 className="text-sm font-bold">Soil History ({tests.length})</h3>
          {tests.map((st) => (
            <div key={st.id} className="rounded-xl bg-farm-bg border border-farm-border p-3 text-xs">
              <div className="flex justify-between font-bold">
                <span>{st.tested_on} · {st.soil_texture.replace('_', ' ')}</span>
                <span className="text-farm-primary">pH {st.ph}</span>
              </div>
              <div className="mt-1 text-farm-muted">
                N: <b>{st.nitrogen_kg_ha}</b> · P: <b>{st.phosphorus_kg_ha}</b> · K: <b>{st.potassium_kg_ha}</b> kg/ha
              </div>
            </div>
          ))}
        </div>
      )}
    </PageReveal>
  );
}
