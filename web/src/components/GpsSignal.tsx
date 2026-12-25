import React from 'react';
import { signalQuality, type GpsFix } from '../geo';
import { useI18n } from '../i18n';

const SIGNAL = {
  good: { text: 'gpsGood', style: 'bg-green-100 text-green-900', bars: 3 },
  ok: { text: 'gpsOk', style: 'bg-amber-100 text-amber-900', bars: 2 },
  weak: { text: 'gpsWeak', style: 'bg-red-100 text-red-900', bars: 1 },
} as const;

/** How exact the GPS is now, as bars, words and metres */
export function GpsSignal({ fix }: { fix: GpsFix | null }) {
  const { t } = useI18n();
  if (!fix) return null;
  const signal = SIGNAL[signalQuality(fix.accuracy)];
  return (
    <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ${signal.style}`}>
      <span className="flex items-end gap-0.5" aria-hidden>
        {[1, 2, 3].map((n) => (
          <span key={n} className={`w-1.5 rounded-sm bg-current ${n > signal.bars ? 'opacity-25' : ''}`} style={{ height: n * 5 }} />
        ))}
      </span>
      {t(signal.text)} (±{Math.round(fix.accuracy)} m)
    </div>
  );
}
