import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ExternalLink, UserPlus, UserRound, X } from 'lucide-react';
import { api, ApiError } from '../api';
import { useI18n } from '../i18n';
import type { StringKey } from '../strings';
import type { Helper, HelperFarm, PlanTask } from '../types';
import { JobCard } from './Jobs';

interface People {
  helpers: Helper[];
  add: (name: string, phone: string) => Promise<Helper>;
  remove: (id: number) => Promise<void>;
}
const Context = createContext<People | null>(null);

/** The people who help on the open farm */
export function PeopleProvider({ farmId, children }: { farmId?: number; children: React.ReactNode }) {
  const [helpers, setHelpers] = useState<Helper[]>([]);
  const load = useCallback(async () => {
    if (farmId) setHelpers(await api.get<Helper[]>(`/farms/${farmId}/helpers`));
  }, [farmId]);
  useEffect(() => {
    setHelpers([]);
    const run = () => void (document.hidden || load().catch(() => undefined)); // they may have said yes meanwhile
    run();
    document.addEventListener('visibilitychange', run);
    return () => document.removeEventListener('visibilitychange', run);
  }, [load]);
  const value = useMemo<People | null>(
    () =>
      farmId
        ? {
            helpers,
            add: async (name, phone) => {
              const helper = await api.post<Helper>(`/farms/${farmId}/helpers`, { name, phone });
              await load();
              return helper;
            },
            remove: async (id) => {
              await api.del(`/farms/${farmId}/helpers/${id}`);
              await load();
            },
          }
        : null,
    [farmId, helpers, load]
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

const PROBLEMS: Record<string, StringKey> = { no_account: 'noAccount', yourself: 'thatIsYou', demo: 'demoNoPeople', too_many: 'tooManyPeople' };

/** Who does this job: the farmer, or a person who has the app too */
export function WhoDoes({ task, onChanged }: { task: PlanTask; onChanged: () => Promise<void> }) {
  const { t } = useI18n();
  const people = useContext(Context);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (!people) return null;
  const chosen = people.helpers.find((h) => h.id === task.helper_id);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMsg('');
    try {
      await action();
    } catch (e) {
      setMsg(t((e instanceof ApiError && PROBLEMS[e.message]) || 'tryAgain'));
    } finally {
      setBusy(false);
    }
  };
  const give = async (helperId: number | null) => {
    await api.post(`/tasks/${task.id}/assign`, { helper_id: helperId });
    await onChanged();
    setOpen(false);
    setAdding(false);
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="flex min-h-[44px] w-full items-center gap-2 rounded-xl bg-farm-bg px-3 text-left text-base font-semibold">
        <UserRound className="h-5 w-5 shrink-0 text-farm-primary" />
        <span className="flex-1">
          {chosen ? t('helperDoes', { name: chosen.name }) : t('giveJob')}
          {chosen?.status === 'asked' && <span className="block text-sm font-normal text-amber-800">{t('waitingYes')}</span>}
        </span>
        <span className="text-sm text-farm-muted">{t('edit')}</span>
      </button>
    );
  }
  const row = 'flex min-h-[48px] flex-1 items-center gap-2 rounded-xl border-2 px-3 text-left text-base font-semibold';
  return (
    <div className="space-y-2 rounded-2xl bg-farm-bg p-3">
      <h4 className="text-base font-bold">{t('whoDoes')}</h4>
      <button type="button" disabled={busy} onClick={() => void run(() => give(null))} className={`${row} w-full ${chosen ? 'border-farm-border bg-white' : 'border-farm-primary bg-green-50'}`}>
        {t('meMyself')}
      </button>
      {people.helpers.map((h) => (
        <div key={h.id} className="flex items-center gap-1">
          <button type="button" disabled={busy} onClick={() => void run(() => give(h.id))} className={`${row} ${h.id === chosen?.id ? 'border-farm-primary bg-green-50' : 'border-farm-border bg-white'}`}>
            <span>{h.name}{h.status === 'asked' && <span className="block text-sm font-normal text-amber-800">{t('waitingYes')}</span>}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            aria-label={`${t('remove')}: ${h.name}`}
            onClick={() => window.confirm(t('removePerson', { name: h.name })) && void run(async () => { await people.remove(h.id); await onChanged(); })}
            className="flex h-12 w-12 shrink-0 items-center justify-center text-red-700"
          >
            <X className="h-6 w-6" />
          </button>
        </div>
      ))}
      {adding ? (
        <form
          className="space-y-2 rounded-xl bg-white p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const helper = await people.add(name.trim(), phone.trim());
              setName('');
              setPhone('');
              await give(helper.id);
            });
          }}
        >
          <p className="text-sm text-farm-muted">{t('personHint')}</p>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('personName')} aria-label={t('personName')} className="farm-input" />
          <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t('personPhone')} aria-label={t('personPhone')} className="farm-input" />
          <button type="submit" disabled={busy || !name.trim() || phone.replace(/\D/g, '').length < 6} className="farm-btn-primary w-full">{t(busy ? 'saving' : 'askPerson')}</button>
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="farm-btn-secondary w-full"><UserPlus className="h-5 w-5" /> {t('addPerson')}</button>
      )}
      {msg && <p role="status" className="rounded-xl bg-amber-100 p-3 text-base">{msg}</p>}
      <button type="button" onClick={() => { setOpen(false); setAdding(false); setMsg(''); }} className="w-full py-2 text-base font-semibold text-farm-muted">{t('close')}</button>
    </div>
  );
}

/** Jobs that other farmers gave to me, and farms that ask for my help */
export function GivenJobs({ farms, onChanged }: { farms: HelperFarm[]; onChanged: () => Promise<void> }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  if (!farms.length) return null;
  const answer = async (farm: HelperFarm, yes: boolean) => {
    setFailed(false);
    try {
      await api.post(`/my-jobs/${farm.helper_id}`, { yes });
      await onChanged();
    } catch {
      setFailed(true);
    }
  };
  return (
    <section className="space-y-3">
      {failed && <p className="rounded-xl bg-amber-100 p-4 text-base">{t('tryAgain')}</p>}
      {farms.map((farm) => {
        const place = [farm.farm_name, farm.village].filter(Boolean).join(', ');
        if (farm.status === 'asked') {
          return (
            <div key={farm.helper_id} className="space-y-3 rounded-2xl border-2 border-amber-400 bg-amber-50 p-4">
              <h2 className="text-lg font-extrabold">{t('asksHelp', { name: farm.owner_name, farm: place })}</h2>
              <p className="text-base">{farm.owner_phone}</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => void answer(farm, false)} className="farm-btn-secondary flex-1">{t('no')}</button>
                <button type="button" onClick={() => void answer(farm, true)} className="farm-btn-primary flex-1">{t('yes')}</button>
              </div>
            </div>
          );
        }
        return (
          <div key={farm.helper_id} className="space-y-3 rounded-2xl border-2 border-sky-300 bg-sky-50 p-4">
            <h2 className="text-lg font-extrabold">{t('jobsFrom', { name: farm.owner_name })}</h2>
            <div className="flex items-center justify-between gap-2 text-base">
              <span>{place}</span>
              <a href={`https://www.google.com/maps/dir/?api=1&destination=${farm.latitude},${farm.longitude}`} target="_blank" rel="noreferrer" className="flex shrink-0 items-center gap-1 font-semibold text-farm-primary">
                {t('showWay')} <ExternalLink className="h-4 w-4" />
              </a>
            </div>
            {!farm.jobs.length && <p className="text-base">{t('noGivenJobs')}</p>}
            {farm.jobs.map((job) => <JobCard key={job.id} task={job} where={job.plot_name ?? undefined} given onChanged={onChanged} />)}
            <button type="button" onClick={() => window.confirm(t('stopHelping', { farm: farm.farm_name })) && void answer(farm, false)} className="w-full py-1 text-base font-semibold text-farm-muted underline">
              {t('stopHelp')}
            </button>
          </div>
        );
      })}
    </section>
  );
}
