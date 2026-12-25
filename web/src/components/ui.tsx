import React from 'react';
import { CheckCircle2, Info, ShieldCheck, Sparkles, TriangleAlert } from 'lucide-react';

export function DataBadge({
  kind,
  label,
}: {
  kind: 'live' | 'simulated' | 'estimate' | 'verified' | 'organic' | 'warning';
  label: string;
}) {
  const styles: Record<string, string> = {
    live: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    simulated: 'bg-amber-100 text-amber-900 border-amber-300',
    estimate: 'bg-yellow-100 text-amber-900 border-yellow-300',
    verified: 'bg-green-100 text-green-900 border-green-300',
    organic: 'bg-lime-100 text-lime-900 border-lime-300',
    warning: 'bg-red-100 text-red-800 border-red-200',
  };
  const Icon =
    kind === 'verified'
      ? ShieldCheck
      : kind === 'live'
      ? CheckCircle2
      : kind === 'organic'
      ? Sparkles
      : kind === 'warning' || kind === 'simulated'
      ? TriangleAlert
      : Info;

  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${styles[kind]}`}
    >
      <Icon className="h-3 w-3 shrink-0" />
      {label}
    </span>
  );
}

export function SectionHeader({
  title,
  subtitle,
  badge,
}: {
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 className="text-lg font-bold tracking-tight text-farm-primary-dark">{title}</h2>
        {subtitle && <p className="text-xs text-farm-muted">{subtitle}</p>}
      </div>
      {badge}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="farm-card flex flex-col items-center gap-3 p-6 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-green-100 text-farm-primary">
        {icon}
      </div>
      <div className="text-base font-bold">{title}</div>
      <p className="max-w-xs text-sm text-farm-muted">{body}</p>
      {action}
    </div>
  );
}
