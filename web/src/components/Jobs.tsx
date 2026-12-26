import React, { useEffect, useState } from 'react';
import { Bug, Camera, Check, Droplets, Hand, Package, Scissors, ShieldPlus, Shovel, Sprout, Store, Wheat, type LucideIcon } from 'lucide-react';
import { api, getAssetUrl } from '../api';
import { indianNumber, localDay, useI18n } from '../i18n';
import type { PlanTask } from '../types';
import { WhoDoes } from './People';

const LOOK: Record<string, { icon: LucideIcon; color: string }> = {
  watering: { icon: Droplets, color: 'bg-sky-100 text-sky-700' },
  sowing: { icon: Sprout, color: 'bg-green-100 text-green-700' },
  seed_quantity: { icon: Wheat, color: 'bg-yellow-100 text-yellow-800' },
  nursery: { icon: Sprout, color: 'bg-lime-100 text-lime-800' },
  fertilizer: { icon: Package, color: 'bg-orange-100 text-orange-700' },
  land_preparation: { icon: Shovel, color: 'bg-amber-100 text-amber-800' },
  field_work: { icon: Hand, color: 'bg-lime-100 text-lime-800' },
  spraying: { icon: Bug, color: 'bg-purple-100 text-purple-700' },
  treatment: { icon: ShieldPlus, color: 'bg-red-100 text-red-700' },
  harvest: { icon: Scissors, color: 'bg-yellow-100 text-yellow-800' },
  selling: { icon: Store, color: 'bg-emerald-100 text-emerald-800' },
};
const DEFAULT_LOOK = { icon: Sprout, color: 'bg-green-100 text-green-700' };

/** Today's work, plus anything still not done from earlier days */
export function dueJobs(tasks: PlanTask[]) {
  return tasks.filter((t) => t.status === 'pending' && t.due_date <= localDay());
}

export function comingJobs(tasks: PlanTask[]) {
  return tasks.filter((t) => t.status === 'pending' && t.due_date > localDay());
}

/** The amount in simple words. Uses the exact numbers from the farming rules, never new ones. */
export function useAmount() {
  const { t, litres } = useI18n();
  return (task: PlanTask): string[] => {
    const q = task.quantity_breakdown as Record<string, number | undefined>;
    const lines: string[] = [];
    const kg = (name: string, value?: number, bagKg?: number) => {
      if (!value) return;
      const bags = bagKg ? ` (${indianNumber(value / bagKg, 1)} ${t('bags')})` : '';
      lines.push(`${name}: ${indianNumber(value, value < 10 ? 1 : 0)} ${t('kg')}${bags}`);
    };
    kg(t('seed'), q.seed_kg);
    kg(t('compost'), q.fym_kg);
    kg(t('dap'), q.dap_kg, 50);
    kg(t('urea'), q.urea_kg, 45);
    kg(t('mop'), q.mop_kg, 50);
    if (q.liters_total) lines.push(litres(q.liters_total));
    if (q.neem_oil_ml) {
      const oil = q.neem_oil_ml >= 1000 ? litres(q.neem_oil_ml / 1000) : `${q.neem_oil_ml} ml`;
      lines.push(`${t('neem')}: ${oil}, ${t('inWater', { amount: litres(q.water_l ?? 0) })}`);
    }
    return lines.length ? lines : [task.quantity_text].filter(Boolean);
  };
}

export function JobIcon({ category, small }: { category: string; small?: boolean }) {
  const { icon: Icon, color } = LOOK[category] ?? DEFAULT_LOOK;
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-2xl ${color} ${small ? 'h-11 w-11' : 'h-16 w-16'}`}>
      <Icon className={small ? 'h-6 w-6' : 'h-9 w-9'} />
    </span>
  );
}

/** One job: what to do, how much, take a photo, done. */
export function JobCard({
  task,
  where,
  given,
  onChanged,
  onDone,
}: {
  task: PlanTask;
  /** Plot and crop, when there is more than one */
  where?: string;
  /** Somebody else's farm gave me this job */
  given?: boolean;
  onChanged: () => Promise<void>;
  /** Runs as soon as the job is saved as finished */
  onDone?: (task: PlanTask) => void;
}) {
  const { t, lang, day } = useI18n();
  const amount = useAmount();
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!photo) return setPreview('');
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const send = async (path: string, body?: FormData) => {
    setBusy(true);
    setFailed(false);
    try {
      await api.post(`/tasks/${task.id}/${path}`, body);
      if (path === 'complete') onDone?.(task);
      await onChanged();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    const fd = new FormData();
    fd.append('completed_by', 'Farmer');
    if (photo) fd.append('photo', photo);
    void send('complete', fd);
  };

  const isDone = task.status === 'done';
  const image = preview || getAssetUrl(task.proof_photo_url);

  return (
    <article className="farm-card space-y-3 p-4">
      <div className="flex items-start gap-3">
        <JobIcon category={task.category} />
        <div className="min-w-0 flex-1">
          {task.status === 'pending' && task.due_date < localDay() && (
            <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-sm font-bold text-red-800">{t('late')}: {day(task.due_date)}</span>
          )}
          {where && <div className="text-sm font-bold text-farm-muted">{where}</div>}
          <h3 className="text-lg font-extrabold leading-snug">{task.title_i18n[lang] || task.title}</h3>
          {amount(task).map((line) => (
            <div key={line} className="text-lg font-bold text-farm-primary">{line}</div>
          ))}
        </div>
      </div>
      <p className="text-base text-farm-muted">{task.description_i18n[lang] || task.description}</p>
      {task.moved_reason && <p className="text-base text-amber-800">{t('movedBecause')}: {task.moved_reason}</p>}
      {image && <img src={image} alt="" className="h-44 w-full rounded-2xl object-cover" />}
      {failed && <p className="text-base text-red-700">{t('tryAgain')}</p>}
      {!given && !isDone && <WhoDoes task={task} onChanged={onChanged} />}
      {isDone ? (
        <button type="button" disabled={busy} onClick={() => void send('reopen')} className="py-2 text-base font-semibold text-farm-muted">
          ✓ {!given && task.helper_id && task.completed_by && task.completed_by !== 'Farmer' ? t('doneBy', { name: task.completed_by }) : t('finished')} · <span className="underline">{t('undo')}</span>
        </button>
      ) : (
        <div className="flex gap-2">
          <label className="farm-btn-secondary flex-1 px-2">
            <Camera className="h-6 w-6" /> {t(photo ? 'changePhoto' : 'takePhoto')}
            <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => e.target.files?.[0] && setPhoto(e.target.files[0])} />
          </label>
          <button type="button" disabled={busy} onClick={finish} className="farm-btn-primary flex-1 px-2">
            <Check className="h-6 w-6" /> {t(busy ? 'saving' : 'done')}
          </button>
        </div>
      )}
    </article>
  );
}

/** A small line for jobs that are not for today. Opens to the full card. */
export function JobRow({ task, onChanged }: { task: PlanTask; onChanged: () => Promise<void> }) {
  const { lang, day } = useI18n();
  const [open, setOpen] = useState(false);
  if (open) return <JobCard task={task} onChanged={onChanged} />;
  return (
    <button type="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-3 py-2 text-left">
      <JobIcon category={task.category} small />
      <span className={`min-w-0 flex-1 ${task.status === 'done' ? 'text-farm-muted' : ''}`}>
        <span className="block text-sm text-farm-muted">{day(task.due_date)}</span>
        <span className="block text-base font-semibold leading-snug">{task.title_i18n[lang] || task.title}</span>
      </span>
      {task.status === 'done' && <Check className="h-6 w-6 shrink-0 text-farm-primary" />}
    </button>
  );
}
