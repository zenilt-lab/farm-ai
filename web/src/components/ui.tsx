import React, { useEffect, useState } from 'react';
import { animate, useReducedMotion } from 'framer-motion';

export function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div>
      <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
      {subtitle && <p className="mt-0.5 text-base text-farm-muted">{subtitle}</p>}
    </div>
  );
}

const TONE = {
  good: 'bg-green-100 text-green-900',
  care: 'bg-amber-100 text-amber-900',
  bad: 'bg-red-100 text-red-900',
};

export function Badge({ tone, children }: { tone: keyof typeof TONE; children: React.ReactNode }) {
  return <span className={`inline-block rounded-full px-3 py-1 text-sm font-bold ${TONE[tone]}`}>{children}</span>;
}

/** A number that runs up to its value */
export function CountUp({ value, show }: { value: number; show: (n: number) => string }) {
  const still = useReducedMotion();
  const [now, setNow] = useState(still ? value : 0);
  useEffect(() => {
    if (still) return setNow(value);
    const run = animate(0, value, { duration: 0.9, ease: 'easeOut', onUpdate: (n) => setNow(Math.round(n)) });
    return () => run.stop();
  }, [value, still]);
  return <>{show(now)}</>;
}

/** A row of choices where one is picked */
export function Choices<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex gap-2 overflow-x-auto">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`min-h-[44px] flex-1 whitespace-nowrap rounded-full px-4 text-base font-semibold ${
            o.value === value ? 'bg-farm-primary text-white' : 'border border-farm-border bg-white'
          }`}
        >
          {o.label}
        </button>
      ))}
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
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-green-100 text-farm-primary">{icon}</div>
      <div className="text-xl font-bold">{title}</div>
      <p className="max-w-xs text-base text-farm-muted">{body}</p>
      {action}
    </div>
  );
}
