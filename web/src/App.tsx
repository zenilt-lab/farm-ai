import React, { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { api, ApiError, cacheLoad, cacheSave, clearSession, getToken, loadUser, saveUser } from './api';
import { Layout } from './components/Layout';
import { I18nProvider } from './i18n';
import { AlertsPage } from './pages/AlertsPage';
import { AuthPage } from './pages/AuthPage';
import { CropChoicePage } from './pages/CropChoicePage';
import { CropHealthPage } from './pages/CropHealthPage';
import { HarvestPage } from './pages/HarvestPage';
import { HomePage } from './pages/HomePage';
import { MapFarmPage } from './pages/MapFarmPage';
import { SeasonPlanPage } from './pages/SeasonPlanPage';
import { SharedTasksPage } from './pages/SharedTasksPage';
import { SoilWaterPage } from './pages/SoilWaterPage';
import { needsFreshForecast, refreshForecast } from './weather';
import type { AlertItem, EnvSnapshot, Farm, SeasonPlan, User } from './types';

function AuthenticatedApp({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [farm, setFarm] = useState<Farm | null>(() => cacheLoad<Farm>('active_farm'));
  const [plan, setPlan] = useState<SeasonPlan | null>(() => cacheLoad<SeasonPlan>('active_plan'));
  const [alerts, setAlerts] = useState<AlertItem[]>([]);

  const loadFarmContext = useCallback(async () => {
    try {
      const farms = await api.get<Farm[]>('/farms');
      const active = farms[0] || null;
      setFarm(active);
      if (active) {
        cacheSave('active_farm', active);
        const [plans, alertList] = await Promise.all([
          api.get<SeasonPlan[]>(`/farms/${active.id}/plans`),
          api.get<AlertItem[]>(`/farms/${active.id}/alerts`),
        ]);
        const activePlan = plans[0] || null;
        setPlan(activePlan);
        if (activePlan) cacheSave('active_plan', activePlan);
        setAlerts(alertList);
        if (needsFreshForecast(active.env_snapshot as EnvSnapshot)) {
          const env = await refreshForecast(active.id);
          setFarm((f) => (f?.id === active.id ? { ...f, env_snapshot: env } : f));
          cacheSave('active_farm', { ...active, env_snapshot: env });
        }
      }
    } catch {
      // Keep cached data available in low-signal rural fields
    }
  }, []);

  useEffect(() => {
    void loadFarmContext();
  }, [loadFarmContext]);

  const reloadPlanAndAlerts = useCallback(async () => {
    if (!farm) return;
    const [plans, alertList] = await Promise.all([
      api.get<SeasonPlan[]>(`/farms/${farm.id}/plans`),
      api.get<AlertItem[]>(`/farms/${farm.id}/alerts`),
    ]);
    const activePlan = plans[0] || null;
    setPlan(activePlan);
    if (activePlan) cacheSave('active_plan', activePlan);
    setAlerts(alertList);
  }, [farm]);

  const unread = alerts.filter((a) => !a.read).length;

  return (
    <Layout user={user} farmId={farm?.id ?? null} unreadAlerts={unread}>
      <Routes>
        <Route path="/" element={<HomePage farm={farm} activePlan={plan} alerts={alerts} />} />
        <Route
          path="/map"
          element={
            <MapFarmPage
              farm={farm}
              onFarmUpdated={(f) => {
                setFarm(f);
                cacheSave('active_farm', f);
                void reloadPlanAndAlerts();
              }}
            />
          }
        />
        <Route
          path="/soil"
          element={
            <SoilWaterPage
              farm={farm}
              onFarmUpdated={(f) => {
                setFarm(f);
                cacheSave('active_farm', f);
              }}
            />
          }
        />
        <Route
          path="/crops"
          element={
            <CropChoicePage
              farm={farm}
              onPlanCreated={(p) => {
                setPlan(p);
                cacheSave('active_plan', p);
              }}
            />
          }
        />
        <Route path="/plan" element={<SeasonPlanPage plan={plan} onPlanReload={reloadPlanAndAlerts} />} />
        <Route path="/health" element={<CropHealthPage farm={farm} onPlanReload={reloadPlanAndAlerts} />} />
        <Route path="/harvest" element={<HarvestPage farm={farm} activePlan={plan} />} />
        <Route
          path="/alerts"
          element={<AlertsPage alerts={alerts} onRefreshAlerts={reloadPlanAndAlerts} onLogout={onLogout} />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(() => (getToken() ? loadUser() : null));
  const [booting, setBooting] = useState(() => !!getToken() && !loadUser());

  useEffect(() => {
    if (!getToken()) return;
    api
      .get<User>('/auth/me')
      .then((u) => {
        saveUser(u);
        setUser(u);
      })
      .catch((err) => {
        // Only sign out when the server rejects the login. No signal must not lock the farmer out.
        if (err instanceof ApiError && err.status === 401) {
          clearSession();
          setUser(null);
        }
      })
      .finally(() => setBooting(false));
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <I18nProvider>
        <BrowserRouter>
          <Routes>
            {/* Public no-login read-only route for shared family/worker checklists */}
            <Route path="/share/:token" element={<SharedTasksPage />} />
            <Route
              path="/*"
              element={
                booting ? (
                  <div className="flex min-h-screen items-center justify-center bg-farm-bg text-sm font-semibold text-farm-primary">
                    Loading FARM AI...
                  </div>
                ) : user ? (
                  <AuthenticatedApp user={user} onLogout={() => setUser(null)} />
                ) : (
                  <AuthPage onAuth={setUser} />
                )
              }
            />
          </Routes>
        </BrowserRouter>
      </I18nProvider>
    </MotionConfig>
  );
}
