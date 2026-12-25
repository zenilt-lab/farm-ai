import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Mic, MicOff, Send, Volume2, X } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import type { Language } from '../types';

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  badge?: string;
}

const SPEECH_LOCALE: Record<Language, string> = {
  en: 'en-IN',
  gu: 'gu-IN',
  hi: 'hi-IN',
};

export function VoiceDrawer({
  open,
  onClose,
  farmId,
}: {
  open: boolean;
  onClose: () => void;
  farmId: number | null;
}) {
  const { lang, setLang, t } = useI18n();
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: 'assistant',
      text:
        lang === 'gu'
          ? 'નમસ્તે! માઇક દબાવો અને આજનું કામ, વરસાદ, ખાતર અથવા રોગ વિશે પૂછો.'
          : lang === 'hi'
          ? 'नमस्ते! माइक दबाएं और आज का काम, बारिश, खाद या रोग के बारे में पूछें।'
          : 'Namaste! Tap the mic and ask about today’s tasks, rain forecast, fertilizer bags, or leaf health.',
    },
  ]);
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
    };
  }, []);

  const speakOut = (text: string) => {
    if (!('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = SPEECH_LOCALE[lang];
      u.rate = 0.95;
      window.speechSynthesis.speak(u);
    } catch {
      // ignore on unsupported WebViews
    }
  };

  const sendQuestion = async (q: string) => {
    const clean = q.trim();
    if (!clean) return;
    setMessages((m) => [...m, { role: 'user', text: clean }]);
    setInput('');

    if (!farmId) {
      const msg = 'Please map a farm first so I can answer using your field data.';
      setMessages((m) => [...m, { role: 'assistant', text: msg }]);
      speakOut(msg);
      return;
    }

    setBusy(true);
    try {
      const res = await api.post<{ reply: string; data_label: string }>('/assistant/ask', {
        farm_id: farmId,
        message: clean,
        language: lang,
      });
      setMessages((m) => [...m, { role: 'assistant', text: res.reply, badge: res.data_label }]);
      speakOut(res.reply);
    } catch (e: any) {
      setMessages((m) => [...m, { role: 'assistant', text: e?.message || 'Could not reach assistant.' }]);
    } finally {
      setBusy(false);
    }
  };

  const toggleMic = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setMessages((m) => [
        ...m,
        {
          role: 'assistant',
          text: 'Voice recognition is not supported on this browser — please type below or use Chrome/Android APK.',
        },
      ]);
      return;
    }
    const rec = new SR();
    rec.lang = SPEECH_LOCALE[lang];
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (evt: any) => {
      const spoken = evt.results?.[0]?.[0]?.transcript || '';
      setListening(false);
      if (spoken) void sendQuestion(spoken);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const quickChips =
    lang === 'gu'
      ? ['આજે શું કામ છે?', 'વરસાદ છે?', 'કેટલું ખાતર?']
      : lang === 'hi'
      ? ['आज क्या काम है?', 'बारिश होगी?', 'कितनी खाद डालें?']
      : ['Tasks today?', 'Rain forecast?', 'Fertilizer bags?', 'Leaf disease help'];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px]"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82vh] w-full max-w-lg flex-col rounded-t-3xl bg-farm-bg p-4 pb-safe shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-farm-primary-dark">FARM AI Voice Helper</h3>
                <p className="text-[11px] text-farm-muted">Speaks EN / ગુજરાતી / हिन्दी from your live farm plan</p>
              </div>
              <div className="flex items-center gap-2">
                {(['en', 'gu', 'hi'] as Language[]).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setLang(l)}
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                      lang === l ? 'bg-farm-primary text-white' : 'bg-white text-farm-primary-dark border border-farm-border'
                    }`}
                  >
                    {l === 'en' ? 'EN' : l === 'gu' ? 'ગુ' : 'हि'}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close voice assistant"
                  className="rounded-full bg-white p-2 text-farm-primary-dark border border-farm-border"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mb-3 flex-1 space-y-2 overflow-y-auto pr-1">
              {messages.map((m, i) => (
                <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-farm-primary text-white rounded-br-sm'
                        : 'bg-white text-farm-primary-dark border border-farm-border rounded-bl-sm'
                    }`}
                  >
                    <p>{m.text}</p>
                    {m.role === 'assistant' && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-farm-muted">
                        <span>{m.badge === 'LIVE_AI' ? 'Live AI' : 'Farm-grounded reply'}</span>
                        <button
                          type="button"
                          onClick={() => speakOut(m.text)}
                          className="inline-flex items-center gap-1 font-semibold text-farm-primary"
                        >
                          <Volume2 className="h-3 w-3" /> Read aloud
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {busy && <div className="text-xs text-farm-muted">Thinking from your farm plan...</div>}
            </div>

            <div className="mb-3 flex flex-wrap gap-1.5">
              {quickChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void sendQuestion(chip)}
                  className="rounded-full border border-farm-border bg-white px-3 py-1 text-xs font-medium text-farm-primary-dark hover:bg-green-50"
                >
                  {chip}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMic}
                aria-label="Toggle microphone"
                className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white shadow-float transition ${
                  listening ? 'bg-red-600 scale-105' : 'bg-farm-primary'
                }`}
              >
                {listening && (
                  <motion.span
                    animate={{ scale: [1, 1.45, 1], opacity: [0.6, 0, 0.6] }}
                    transition={{ repeat: Infinity, duration: 1.2 }}
                    className="absolute inset-0 rounded-full bg-red-400"
                  />
                )}
                {listening ? <MicOff className="relative h-5 w-5" /> : <Mic className="relative h-5 w-5" />}
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void sendQuestion(input)}
                placeholder={listening ? t('listening') : t('askPlaceholder')}
                className="farm-input flex-1"
              />
              <button
                type="button"
                onClick={() => void sendQuestion(input)}
                disabled={!input.trim() || busy}
                aria-label="Send question"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-farm-primary text-white disabled:opacity-50"
              >
                <Send className="h-5 w-5" />
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
