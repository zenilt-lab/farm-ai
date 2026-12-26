import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { api, ApiError, cacheLoad, cacheSave, clearSession, getToken, loadUser, saveUser, WAKING_EVENT } from './api';
import { BACK, PhoneBackButton, useBack } from './back';
import { Layout } from './components/Layout';
import { GivenJobs, PeopleProvider } from './components/People';
import { WeatherWarning } from './components/Weather';
import { I18nProvider, useI18n } from './i18n';
import { AlertsPage } from './pages/AlertsPage';
import { AuthPage } from './pages/AuthPage';
import { CropChoicePage } from './pages/CropChoicePage';
import { FarmsPage } from './pages/FarmsPage';
import { CropHealthPage } from './pages/CropHealthPage';
import { HarvestPage } from './pages/HarvestPage';
import { HomePage } from './pages/HomePage';
import { MapFarmPage } from './pages/MapFarmPage';
import { SeasonPlanPage } from './pages/SeasonPlanPage';
import { SetupPage } from './pages/SetupPage';
import { SharedTasksPage } from './pages/SharedTasksPage';
import { SoilWaterPage } from './pages/SoilWaterPage';
import { scheduleReminders } from './reminders';
import { needsFreshForecast, refreshForecast, watchWeather } from './weather';
import type { AlertItem, Farm, HelperFarm, SeasonPlan, User, WeatherMove } from './types';

const ACTIVE_FARM = 'active_farm_id';
const WEATHER_TIMER_MS = 10 * 60 * 1000;

function WakingNotice() {
  const { t } = useI18n();
  const [waking, setWaking] = useState(false);
  useEffect(() => {
    const onChange = (e: Event) => setWaking((e as CustomEvent<boolean>).detail);
    window.addEventListener(WAKING_EVENT, onChange);
    return () => window.removeEventListener(WAKING_EVENT, onChange);
  }, []);
  if (!waking) return null;
  return (
    <div role="status" className="fixed inset-x-4 bottom-24 z-[2000] mx-auto max-w-md rounded-xl bg-amber-100 px-4 py-3 text-center text-base font-semibold text-amber-900 shadow-lg">
      {t('starting')}
    </div>
  );
}

function AuthenticatedApp({ user, onLogout }: { user: User; onLogout: () => void }) {
  const { lang, t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [farms, setFarms] = useState<Farm[]>(() => cacheLoad<Farm[]>('farms') ?? []);
  const [plans, setPlans] = useState<Record<number, SeasonPlan[]>>(() => cacheLoad('plans') ?? {});
  const [farmId, setFarmId] = useState<number | null>(() => cacheLoad<number>(ACTIVE_FARM));
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [moves, setMoves] = useState<WeatherMove[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [chosen, setChosen] = useState(false); // with several farms, each visit starts by choosing one
  const [offline, setOffline] = useState(false);
  const [helping, setHelping] = useState<HelperFarm[]>(() => cacheLoad('helping') ?? []);

  const farm = farms.find((f) => f.id === farmId) ?? farms[0] ?? null;
  const farmPlans = (farm && plans[farm.id]) || [];

  const loadPlans = useCallback(async (id: number) => {
    const rows = await api.get<SeasonPlan[]>(`/farms/${id}/plans`);
    setPlans((all) => ({ ...all, [id]: rows }));
  }, []);

  const loadAlerts = useCallback(async () => {
    if (!farm) return;
    const [alertRows, moveRows] = await Promise.all([
      api.get<AlertItem[]>(`/farms/${farm.id}/alerts`),
      api.get<WeatherMove[]>(`/farms/${farm.id}/weather-moves?lang=${lang}`),
    ]);
    setAlerts(alertRows);
    setMoves(moveRows);
  }, [farm?.id, lang]);

  const loadHelping = useCallback(async () => setHelping(await api.get<HelperFarm[]>('/my-jobs')), []);
  useEffect(() => cacheSave('helping', helping), [helping]);
  // Again on every return to the app: another farmer may have given a job, or a helper may have finished one
  useEffect(() => {
    const run = () => {
      if (document.hidden) return;
      loadHelping().catch(() => undefined);
      if (farm) loadPlans(farm.id).catch(() => undefined);
    };
    loadHelping().catch(() => undefined);
    document.addEventListener('visibilitychange', run);
    return () => document.removeEventListener('visibilitychange', run);
  }, [loadHelping, loadPlans, farm?.id]);

  const reload = useCallback(async () => {
    if (farm) await Promise.all([loadPlans(farm.id), loadAlerts()]);
  }, [farm?.id, loadPlans, loadAlerts]);

  useEffect(() => {
    void (async () => {
      try {
        const rows = await api.get<Farm[]>('/farms');
        await Promise.all(rows.map((f) => loadPlans(f.id)));
        setFarms(rows);
      } catch {
        setOffline(true); // keep showing what was saved on the phone
      } finally {
        setLoaded(true);
      }
    })();
  }, [loadPlans]);

  useEffect(() => {
    setAlerts([]);
    setMoves([]);
    loadAlerts().catch(() => undefined);
  }, [loadAlerts]);

  useEffect(() => cacheSave('farms', farms), [farms]);
  useEffect(() => cacheSave('plans', plans), [plans]);

  // Checks every farm's weather four times a day: on opening the app, and while it stays open
  const latest = useRef({ farms, plans, lang, loadAlerts });
  latest.current = { farms, plans, lang, loadAlerts };
  useEffect(() => {
    if (!loaded || !farms.length) return;
    let busy = false;
    const check = async () => {
      if (busy || document.hidden) return;
      busy = true;
      let changed = false;
      for (const f of latest.current.farms.filter((x) => needsFreshForecast(x.env_snapshot))) {
        try {
          const env = await refreshForecast(f, latest.current.plans[f.id] ?? [], latest.current.lang);
          setFarms((all) => all.map((x) => (x.id === f.id ? { ...x, env_snapshot: env } : x)));
          changed = true;
        } catch {
          // no signal: the timer tries again
        }
      }
      if (changed) await latest.current.loadAlerts().catch(() => undefined);
      busy = false;
    };
    void check();
    const timer = setInterval(() => void check(), WEATHER_TIMER_MS);
    const onShow = () => void check();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [loaded, farms.length]);

  useEffect(() => {
    if (!loaded) return;
    scheduleReminders(farms, plans, lang, helping).catch((e) => console.warn('Reminders were not set', e));
    watchWeather(farms, plans, lang).catch((e) => console.warn('The background weather check was not set', e));
  }, [loaded, farms, plans, lang, helping]);

  const chooseFarm = (id: number) => {
    setChosen(true);
    setFarmId(id);
    cacheSave(ACTIVE_FARM, id);
  };

  const saveFarm = (f: Farm) => {
    const isNew = !farms.some((x) => x.id === f.id);
    setFarms((all) => (isNew ? [f, ...all] : all.map((x) => (x.id === f.id ? f : x))));
    if (!isNew) return;
    setPlans((all) => ({ ...all, [f.id]: [] }));
    chooseFarm(f.id);
    navigate('/'); // continues with the next guided step
  };

  const removeFarm = () => {
    setFarms((all) => all.filter((f) => f.id !== farm?.id));
    setChosen(false);
    navigate('/');
  };

  const acceptMoves = async () => {
    if (!farm) return;
    await api.post(`/farms/${farm.id}/weather-moves?lang=${lang}`);
    await reload();
  };

  const settingUp = !!farm && plans[farm.id]?.length === 0;
  const mustChoose = !farm || (farms.length > 1 && !chosen);
  // From the home page of one farm, back leads to the list of farms
  useBack(BACK.farm, pathname === '/' && farms.length > 1 && chosen, () => setChosen(false));
  const warning = <WeatherWarning moves={moves} onAccept={acceptMoves} />;
  const given = <GivenJobs farms={helping} onChanged={loadHelping} />;
  const farmList = <FarmsPage farms={farms} plans={plans} given={given} onChoose={(id) => { chooseFarm(id); navigate('/'); }} />;

  const homeScreen = () => {
    if (!loaded && !farms.length) return <div className="farm-card h-60 animate-pulse" />;
    if (mustChoose) return farmList;
    if (settingUp) return <SetupPage key={farm.id} farm={farm} onSaved={saveFarm} onPlanCreated={reload} />;
    return <HomePage farm={farm} plans={farmPlans} warning={warning} given={given} onReload={reload} />;
  };

  return (
    <PeopleProvider farmId={farm?.id}>
    <Layout user={user} farm={farm} showMenu={!mustChoose && !settingUp} unreadAlerts={alerts.filter((a) => !a.read).length}>
      {offline && <div className="mb-3 rounded-xl bg-amber-100 px-4 py-3 text-base text-amber-900">{t('offlineSwitch')}</div>}
      <Routes>
        <Route path="/" element={homeScreen()} />
        <Route path="/farms" element={farmList} />
        <Route path="/new" element={<SetupPage key="new" farm={null} onSaved={saveFarm} onPlanCreated={reload} />} />
        <Route path="/map" element={<MapFarmPage key={farm?.id ?? 'none'} farm={farm} onSaved={saveFarm} onDeleted={removeFarm} />} />
        <Route path="/soil" element={<SoilWaterPage key={farm?.id} farm={farm} />} />
        <Route path="/crops" element={<CropChoicePage key={farm?.id} farm={farm} onPlanCreated={reload} />} />
        <Route path="/plan" element={<SeasonPlanPage key={farm?.id} farm={farm} plans={farmPlans} warning={warning} onReload={reload} />} />
        <Route path="/health" element={<CropHealthPage key={farm?.id} farm={farm} cropId={farmPlans[0]?.crop_id} onPlanReload={reload} />} />
        <Route path="/harvest" element={<HarvestPage key={farm?.id} farm={farm} plans={farmPlans} />} />
        <Route path="/alerts" element={<AlertsPage alerts={alerts} onRefreshAlerts={loadAlerts} onLogout={onLogout} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
    </PeopleProvider>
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
        <WakingNotice />
        <BrowserRouter>
          <PhoneBackButton />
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
