import React, { useEffect, useRef, useState } from 'react';
import { Mic, Send, Volume2, X } from 'lucide-react';
import { api, ApiError } from '../api';
import { useI18n } from '../i18n';
import type { AssistantReply, Language } from '../types';
import { installVoice, listen, speak, stopListening, stopSpeaking, VoiceError } from '../voice';

interface Message {
  from: 'farmer' | 'app';
  text: string;
  choices?: string[];
}

const LANGUAGES: [Language, string][] = [['gu', 'ગુજરાતી'], ['hi', 'हिन्दी'], ['en', 'English']];

export function VoiceDrawer({ onClose, farmId }: { onClose: () => void; farmId: number }) {
  const { lang, setLang, t } = useI18n();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [state, setState] = useState<'ready' | 'listening' | 'thinking'>('ready');
  const [noVoice, setNoVoice] = useState(false);
  const open = useRef(true);
  const asked = useRef<AssistantReply['asked']>(undefined);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      stopListening();
      stopSpeaking();
    };
  }, []);
  useEffect(() => {
    void end.current?.scrollIntoView({ block: 'end' });
  }, [messages, state]);

  const say = (text: string) =>
    speak(text, lang)
      .then((spoken) => setNoVoice(!spoken))
      .catch(() => setNoVoice(true));

  const reply = (text: string, choices?: string[]) => {
    if (!open.current) return; // closed while waiting: stay silent
    setMessages((all) => [...all, { from: 'app', text, choices }]);
    void say(text);
  };

  const ask = async (question: string) => {
    const message = question.trim();
    if (!message) return;
    stopSpeaking();
    setInput('');
    setMessages((all) => [...all, { from: 'farmer', text: message }]);
    setState('thinking');
    try {
      const answer = await api.post<AssistantReply>('/assistant/ask', { farm_id: farmId, message, language: lang, asked: asked.current });
      asked.current = answer.asked;
      reply(answer.reply, answer.choices);
    } catch (e) {
      reply(t(e instanceof ApiError ? 'tryAgain' : 'noSignal'));
    } finally {
      setState('ready');
    }
  };

  const onMic = async () => {
    if (state === 'listening') return stopListening();
    setState('listening');
    try {
      const heard = await listen(lang);
      if (open.current) await ask(heard);
    } catch (e) {
      reply(t(e instanceof VoiceError ? e.problem : 'notHeard'));
    } finally {
      setState('ready');
    }
  };

  const listening = state === 'listening';
  return (
    <div className="fixed inset-0 z-[1500] flex items-end justify-center bg-black/40" onClick={onClose}>
      <section
        role="dialog"
        aria-label={t('speak')}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-lg flex-col rounded-t-3xl bg-farm-bg p-4 pb-safe"
      >
        <div className="flex items-center gap-2">
          {LANGUAGES.map(([code, name]) => (
            <button
              key={code}
              type="button"
              disabled={state !== 'ready'}
              onClick={() => setLang(code)}
              className={`min-h-[44px] flex-1 rounded-full border text-base font-semibold ${
                lang === code ? 'border-farm-primary bg-farm-primary text-white' : 'border-farm-border bg-white'
              }`}
            >
              {name}
            </button>
          ))}
          <button type="button" onClick={onClose} aria-label={t('close')} className="flex h-11 w-11 items-center justify-center">
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="my-3 min-h-[8rem] flex-1 space-y-2 overflow-y-auto" aria-live="polite">
          {messages.length === 0 && (
            <>
              <p className="py-1 text-lg font-bold">{t('youCanAsk')}</p>
              {(['askWork', 'askRain', 'askPrice', 'askSell'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  disabled={state !== 'ready'}
                  onClick={() => void ask(t(key))}
                  className="block min-h-[48px] w-full rounded-2xl border border-farm-border bg-white px-4 text-left text-lg"
                >
                  {t(key)}
                </button>
              ))}
            </>
          )}
          {messages.map((m, i) =>
            m.from === 'farmer' ? (
              <p key={i} className="ml-10 rounded-2xl rounded-br-sm bg-farm-primary px-4 py-3 text-lg text-white">{m.text}</p>
            ) : (
              <div key={i} className="mr-6 flex items-start gap-1 rounded-2xl rounded-bl-sm border border-farm-border bg-white py-2 pl-4 pr-1">
                <p className="flex-1 py-1 text-lg">{m.text}</p>
                <button type="button" onClick={() => void say(m.text)} aria-label={t('readAloud')} className="flex h-11 w-11 shrink-0 items-center justify-center text-farm-primary">
                  <Volume2 className="h-6 w-6" />
                </button>
              </div>
            )
          )}
          {state === 'ready' && messages[messages.length - 1]?.choices && (
            <div className="grid grid-cols-2 gap-2">
              {messages[messages.length - 1].choices!.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  onClick={() => void ask(choice)}
                  className="min-h-[48px] rounded-2xl border-2 border-farm-primary bg-white px-3 text-lg font-bold text-farm-primary"
                >
                  {choice}
                </button>
              ))}
            </div>
          )}
          {noVoice && (
            <button type="button" onClick={installVoice} className="w-full rounded-2xl bg-amber-100 px-4 py-3 text-left text-base text-amber-900">
              {t('addVoice')}
            </button>
          )}
          <div ref={end} />
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => void onMic()}
            disabled={state === 'thinking'}
            aria-label={t(listening ? 'listening' : 'tapAndSpeak')}
            className={`flex h-20 w-20 items-center justify-center rounded-full text-white shadow-lg active:scale-95 disabled:opacity-50 ${
              listening ? 'animate-pulse bg-red-600' : 'bg-farm-primary'
            }`}
          >
            <Mic className="h-10 w-10" />
          </button>
          <p role="status" className="text-lg font-bold">
            {t(listening ? 'listening' : state === 'thinking' ? 'thinking' : 'tapAndSpeak')}
          </p>
        </div>

        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(input);
          }}
        >
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={t('orType')} aria-label={t('orType')} className="farm-input flex-1" />
          <button type="submit" disabled={!input.trim() || state !== 'ready'} aria-label={t('send')} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-farm-primary text-white disabled:opacity-50">
            <Send className="h-5 w-5" />
          </button>
        </form>
      </section>
    </div>
  );
}
