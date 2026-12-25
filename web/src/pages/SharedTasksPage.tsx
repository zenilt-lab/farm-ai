import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { DataBadge } from '../components/ui';

export function SharedTasksPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!token) return;
    api
      .get(`/shared/${token}`)
      .then(setData)
      .catch((e) => setErr(e?.message || 'Link invalid or expired.'));
  }, [token]);

  if (err) {
    return (
      <div className="min-h-screen bg-farm-bg p-6 flex items-center justify-center">
        <div className="farm-card p-6 text-center max-w-sm">
          <div className="font-bold text-red-700">{err}</div>
        </div>
      </div>
    );
  }
  if (!data) {
    return <div className="min-h-screen bg-farm-bg p-8 text-center text-sm text-farm-muted">Loading shared farm tasks...</div>;
  }

  return (
    <div className="min-h-screen bg-farm-bg p-4 pb-10">
      <div className="mx-auto max-w-lg space-y-4">
        <div className="rounded-3xl bg-farm-primary p-5 text-white shadow-float">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-green-100">Read-Only Shared Checklist</span>
            <DataBadge kind="verified" label="FARM AI" />
          </div>
          <h1 className="mt-1 text-2xl font-extrabold">{data.farm_name}</h1>
          <p className="text-xs text-green-100">
            {data.village} · {data.crop_name} ({data.farming_method}) · Sown {data.sowing_date}
          </p>
        </div>

        <div className="space-y-2.5">
          {data.tasks.map((tk: any) => (
            <div key={tk.id} className={`farm-card p-4 ${tk.status === 'done' ? 'opacity-70' : ''}`}>
              <div className="flex items-center justify-between text-xs font-bold text-farm-primary">
                <span>{tk.due_date} · {tk.category.replace('_', ' ').toUpperCase()}</span>
                {tk.status === 'done' && <CheckCircle2 className="h-4 w-4" />}
              </div>
              <div className="mt-1 text-sm font-extrabold text-farm-primary-dark">{tk.title}</div>
              <p className="mt-0.5 text-xs text-farm-muted">{tk.description}</p>
              {tk.quantity_text && (
                <div className="mt-2 rounded-xl bg-farm-bg px-3 py-1.5 text-xs font-semibold">{tk.quantity_text}</div>
              )}
              {tk.moved_reason && (
                <div className="mt-1.5 text-[11px] font-medium text-amber-800">Moved: {tk.moved_reason}</div>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center justify-center gap-1.5 text-[11px] text-farm-muted pt-2">
          <ShieldCheck className="h-3.5 w-3.5 text-farm-primary" /> Verified rule quantities · {data.rule_source}
        </div>
      </div>
    </div>
  );
}
