/**
 * One step back, for the phone's back button and the arrow at the top.
 * Many steps of this app are not pages of their own, so each screen says here what "back" means for it.
 */
import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { App as Phone } from '@capacitor/app';

/** What is open on top of the rest goes first */
export const BACK = { app: 0, farm: 1, page: 2, part: 3, overlay: 4 } as const;

interface Step {
  level: number;
  run: () => void;
}
const steps: Step[] = [];

export function goBack() {
  let top: Step | undefined;
  for (const step of steps) if (!top || step.level >= top.level) top = step;
  top?.run();
}

/** While `active`, back runs `run` instead of leaving the screen. */
export function useBack(level: number, active: boolean, run: () => void) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (!active) return;
    const step = { level, run: () => latest.current() };
    steps.push(step);
    return () => void steps.splice(steps.indexOf(step), 1);
  }, [level, active]);
}

/** Used once, around all pages: goes to the page before, and from the first page puts the app away without closing it. */
export function PhoneBackButton() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useBack(BACK.app, true, () => {
    if (pathname === '/') {
      if (Capacitor.isNativePlatform()) void Phone.minimizeApp();
    } else if (window.history.state?.idx > 0) navigate(-1);
    else navigate('/', { replace: true });
  });

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = Phone.addListener('backButton', goBack);
    return () => void listener.then((l) => l.remove());
  }, []);
  return null;
}
