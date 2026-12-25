import React, { useEffect, useRef, useState } from 'react';
import { MapPin, Search, X } from 'lucide-react';
import { distanceM, type LatLng } from '../geo';
import { indianNumber, useI18n } from '../i18n';
import { loadPlaces, matchPlaces, searchOnline, uniquePlaces, type Place } from '../places';

const SHOWN = 8;
const ENOUGH = 3; // with fewer from the list in the app, look online too
const TYPING_PAUSE_MS = 600;

/** Finds a village or town, with suggestions while typing */
export function PlaceSearch({ near, onPick }: { near: LatLng | null; onPick: (at: LatLng) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [places, setPlaces] = useState<Place[]>([]);
  const [state, setState] = useState<'done' | 'searching' | 'notFound' | 'searchFailed'>('done');
  const input = useRef<HTMLInputElement>(null);
  const nearNow = useRef(near); // GPS changes every second and must not start a new search
  nearNow.current = near;

  useEffect(() => void loadPlaces().catch(() => undefined), []);

  useEffect(() => {
    const typed = text.trim();
    if (!open || typed.length < 2) {
      setPlaces([]);
      setState('done');
      return;
    }
    const stop = new AbortController();
    let timer = 0;
    void loadPlaces()
      .catch(() => [])
      .then((all) => {
        if (stop.signal.aborted) return;
        const own = matchPlaces(all, typed, nearNow.current, SHOWN);
        setPlaces(own);
        if (own.length >= ENOUGH || typed.length < 3) return setState('done');
        setState('searching');
        timer = window.setTimeout(async () => {
          try {
            const both = uniquePlaces([...own, ...(await searchOnline(typed, nearNow.current, stop.signal))]).slice(0, SHOWN);
            if (stop.signal.aborted) return;
            setPlaces(both);
            setState(both.length ? 'done' : 'notFound');
          } catch {
            if (!stop.signal.aborted) setState(own.length ? 'done' : 'searchFailed');
          }
        }, TYPING_PAUSE_MS);
      });
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [text, open]);

  const pick = (p: Place) => {
    setText(p.name);
    setOpen(false);
    input.current?.blur(); // closes the keyboard
    onPick(p.at);
  };

  return (
    <form
      className="relative"
      onSubmit={(e) => {
        e.preventDefault();
        if (places[0]) pick(places[0]);
        else setOpen(true);
      }}
    >
      <div className="flex gap-2">
        <div className="relative flex-1">
          <input
            ref={input}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            placeholder={t('findVillage')}
            aria-label={t('findVillage')}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="farm-input w-full pr-12"
          />
          {text && (
            <button
              type="button"
              aria-label={t('clear')}
              onClick={() => {
                setText('');
                input.current?.focus();
              }}
              className="absolute right-0 top-0 flex h-full w-12 items-center justify-center text-farm-muted"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        <button type="submit" aria-label={t('find')} className="farm-btn-primary px-4">
          <Search className="h-5 w-5" />
        </button>
      </div>
      {open && (places.length > 0 || state !== 'done') && (
        <div className="farm-card absolute inset-x-0 top-full z-[1100] mt-1 max-h-[50vh] overflow-y-auto">
          <ul className="divide-y divide-farm-border">
            {places.map((p) => (
              <li key={`${p.name}${p.at}`}>
                <button type="button" onClick={() => pick(p)} className="flex min-h-[56px] w-full items-center gap-3 px-3 py-2 text-left">
                  <MapPin className="h-5 w-5 shrink-0 text-farm-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-lg font-bold leading-tight">{p.name}</span>
                    <span className="text-base text-farm-muted">{p.area}</span>
                  </span>
                  {near && <span className="shrink-0 text-base text-farm-muted">{indianNumber(Math.round(distanceM(near, p.at) / 1000))} {t('km')}</span>}
                </button>
              </li>
            ))}
          </ul>
          {state !== 'done' && <p role="status" className="p-3 text-base">{t(state === 'searching' ? 'thinking' : state)}</p>}
          <p className="px-3 py-1.5 text-xs text-farm-muted">{t('placeList')}</p>
        </div>
      )}
    </form>
  );
}
