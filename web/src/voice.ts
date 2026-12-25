import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import type { Language } from './types';

const LOCALE: Record<Language, string> = { en: 'en-IN', gu: 'gu-IN', hi: 'hi-IN' };
const LISTEN_LIMIT_MS = 20_000; // some phones never report that they stopped listening

/** The text key of what went wrong, so the farmer reads it in their language */
export type VoiceProblem = 'micBlocked' | 'voiceMissing' | 'notHeard' | 'noSignal';
export class VoiceError extends Error {
  constructor(readonly problem: VoiceProblem) {
    super(problem);
  }
}

let stopWebListening: (() => void) | null = null;

async function listenOnPhone(lang: Language): Promise<string> {
  if (!(await SpeechRecognition.available()).available) throw new VoiceError('voiceMissing');
  if ((await SpeechRecognition.requestPermissions()).speechRecognition !== 'granted') throw new VoiceError('micBlocked');
  try {
    const { matches } = await SpeechRecognition.start({ language: LOCALE[lang], maxResults: 1, partialResults: false, popup: false });
    if (matches?.[0]) return matches[0];
  } catch (e) {
    const reason = e instanceof Error ? e.message : '';
    if (/network|server/i.test(reason)) throw new VoiceError('noSignal');
    if (/permission/i.test(reason)) throw new VoiceError('micBlocked');
  }
  throw new VoiceError('notHeard');
}

function listenInBrowser(lang: Language): Promise<string> {
  const Recognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!Recognition) return Promise.reject(new VoiceError('voiceMissing'));
  return new Promise((resolve, reject) => {
    const rec = new Recognition();
    rec.lang = LOCALE[lang];
    rec.onresult = (e: any) => resolve(e.results[0][0].transcript);
    rec.onerror = (e: any) =>
      reject(new VoiceError(e.error === 'not-allowed' ? 'micBlocked' : e.error === 'network' ? 'noSignal' : 'notHeard'));
    rec.onend = () => reject(new VoiceError('notHeard')); // no effect once there is a result
    stopWebListening = () => rec.stop();
    rec.start();
  });
}

/** Listens once and gives back what was said. */
export async function listen(lang: Language): Promise<string> {
  stopSpeaking();
  let timer = 0;
  const limit = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => {
      stopListening();
      reject(new VoiceError('notHeard'));
    }, LISTEN_LIMIT_MS);
  });
  try {
    return await Promise.race([Capacitor.isNativePlatform() ? listenOnPhone(lang) : listenInBrowser(lang), limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Ends listening early. What was said so far is still used. */
export function stopListening() {
  if (Capacitor.isNativePlatform()) void SpeechRecognition.stop().catch(() => undefined);
  else stopWebListening?.();
}

/** Says the text aloud. False when the phone has no voice for this language. onEnd runs when it is finished or stopped. */
export async function speak(text: string, lang: Language, onEnd?: () => void): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    if (!(await TextToSpeech.isLanguageSupported({ lang: LOCALE[lang] })).supported) return false;
    // Interrupted speech ends with an error, which is not a problem
    void TextToSpeech.speak({ text, lang: LOCALE[lang], rate: 0.9 }).catch(() => undefined).then(onEnd);
    return true;
  }
  if (!window.speechSynthesis) return false;
  window.speechSynthesis.cancel();
  const words = new SpeechSynthesisUtterance(text);
  words.lang = LOCALE[lang];
  words.rate = 0.9;
  words.onend = words.onerror = () => onEnd?.();
  window.speechSynthesis.speak(words);
  return true;
}

export function stopSpeaking() {
  if (Capacitor.isNativePlatform()) void TextToSpeech.stop().catch(() => undefined);
  else window.speechSynthesis?.cancel();
}

/** Opens the phone's own page for adding a voice, such as Gujarati. */
export function installVoice() {
  void TextToSpeech.openInstall().catch(() => undefined);
}
