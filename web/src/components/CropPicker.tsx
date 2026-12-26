import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { BACK, useBack } from '../back';
import { CROP_NAMES, cropPicture } from '../crops';
import { useI18n } from '../i18n';

const SHOWN = 3;
const COMMON = ['groundnut', 'cotton', 'wheat', 'cumin'];

/** The farmer's own crops as buttons, and every other crop behind one more button with a search */
export function CropPicker({
  value,
  onChange,
  own,
  crops = Object.keys(CROP_NAMES),
}: {
  value: string;
  onChange: (cropId: string) => void;
  own: string[];
  crops?: string[];
}) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const close = () => {
    setOpen(false);
    setText('');
  };
  useBack(BACK.part, open, close);

  const first = [...new Set([...own, ...COMMON])].filter((id) => crops.includes(id)).slice(0, Math.max(SHOWN, new Set(own).size));
  const buttons = first.includes(value) ? first : [value, ...first.slice(0, SHOWN - 1)];
  const wanted = text.trim().toLowerCase();
  const found = crops.filter((id) => Object.values(CROP_NAMES[id]).some((name) => name.toLowerCase().includes(wanted)));
  const pick = (id: string) => {
    onChange(id);
    close();
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {buttons.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === value}
            onClick={() => pick(id)}
            className={`min-h-[48px] rounded-full px-4 text-base font-semibold ${id === value ? 'bg-farm-primary text-white' : 'border border-farm-border bg-white'}`}
          >
            <span aria-hidden>{cropPicture(id)}</span> {CROP_NAMES[id][lang]}
          </button>
        ))}
        <button
          type="button"
          aria-expanded={open}
          onClick={() => (open ? close() : setOpen(true))}
          className="flex min-h-[48px] items-center gap-2 rounded-full border-2 border-farm-primary bg-white px-4 text-base font-bold text-farm-primary"
        >
          <Search className="h-5 w-5" /> {t('cropSearch')}
        </button>
      </div>
      {open && (
        <div className="farm-card space-y-3 p-3">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('findCrop')} aria-label={t('findCrop')} className="farm-input" />
          <div className="grid max-h-[50vh] grid-cols-3 gap-2 overflow-y-auto">
            {found.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => pick(id)}
                className={`flex min-h-[76px] flex-col items-center justify-center rounded-2xl px-1 py-2 text-center text-sm font-semibold leading-tight ${id === value ? 'bg-green-100 ring-2 ring-farm-primary' : 'bg-farm-bg'}`}
              >
                <span aria-hidden className="text-2xl">{cropPicture(id)}</span> {CROP_NAMES[id][lang]}
              </button>
            ))}
          </div>
          {!found.length && <p className="text-base">{t('noCrop')}</p>}
        </div>
      )}
    </div>
  );
}
