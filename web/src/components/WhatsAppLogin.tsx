import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2, MessageCircle } from 'lucide-react';
import { api, ApiError, saveSession } from '../api';
import { BACK, useBack } from '../back';
import { useI18n } from '../i18n';
import type { User } from '../types';

interface Session {
  access_token: string;
  user: User;
}
interface Verified {
  ticket: string;
  session: Session | null; // empty = new person
  ask_password: boolean;
  old_password_off: boolean;
}
type Step = 'number' | 'code' | 'name' | 'password';

const AGAIN_SECONDS = 60;
const ERRORS = {
  bad_number: 'waBadNumber', not_on_whatsapp: 'waNotOn', wrong_code: 'waWrong', code_expired: 'waExpired',
  too_many: 'waMany', wait: 'waWait', unavailable: 'waOff',
} as const;

/** Number, code from WhatsApp, and for a new person the name. One question at a time. */
export function WhatsAppLogin({ forgot, onDone, onPassword }: { forgot: boolean; onDone: (user: User) => void; onPassword: () => void }) {
  const { lang, t } = useI18n();
  const [step, setStep] = useState<Step>('number');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const [answer, setAnswer] = useState<Verified | null>(null);
  const user = useRef<User | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const finish = () => user.current && onDone(user.current);
  const toNumber = () => {
    setStep('number');
    setCode('');
    setError('');
  };
  useBack(BACK.part, step === 'code' || step === 'name', toNumber);
  useBack(BACK.part, step === 'password', finish);

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await work();
    } catch (err) {
      if (!(err instanceof ApiError)) setError(t('noSignal'));
      else {
        const known = ERRORS[err.message as keyof typeof ERRORS];
        setError(known ? t(known) : err.message);
        if (err.message === 'code_expired') {
          setCode('');
          if (step !== 'code') setStep('number');
        }
        if (err.message === 'wait') setStep('code'); // the code from a moment ago still works
      }
    } finally {
      setBusy(false);
    }
  };

  const keep = (session: Session) => {
    saveSession(session.access_token, session.user);
    user.current = session.user;
  };

  const send = () =>
    run(async () => {
      await api.post('/auth/whatsapp/start', { phone });
      setCode('');
      setWait(AGAIN_SECONDS);
      setStep('code');
    });

  const check = (typed: string) =>
    run(async () => {
      const res = await api.post<Verified>('/auth/whatsapp/verify', { phone, code: typed });
      setAnswer(res);
      if (!res.session) {
        setStep('name');
        return;
      }
      keep(res.session);
      if (forgot || res.ask_password) setStep('password');
      else finish();
    });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 'number') void send();
    if (step === 'code') void check(code);
    if (step === 'name')
      void run(async () => {
        keep(await api.post<Session>('/auth/whatsapp/finish', { ticket: answer?.ticket, name, language: lang }));
        setStep('password');
      });
    if (step === 'password')
      void run(async () => {
        keep(await api.post<Session>('/auth/whatsapp/password', { ticket: answer?.ticket, password }));
        finish();
      });
  };

  const title = { number: t('waTitle'), code: t('waCode'), name: t('waName'), password: t('waPassTitle') }[step];
  const button = { number: t('waSend'), code: t('waCheck'), name: t('next'), password: t('save') }[step];
  const link = 'min-h-[44px] flex-1 text-sm font-semibold text-farm-primary disabled:text-slate-400';

  return (
    <form onSubmit={submit} className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-extrabold text-farm-primary-dark">
        <MessageCircle className="h-5 w-5 shrink-0 text-green-600" />
        {title}
      </h2>

      {step === 'number' && (
        <>
          <p className="text-sm text-farm-muted">{t('waHint')}</p>
          <input required autoFocus={forgot} type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t('waPhone')} aria-label={t('waPhone')} className="farm-input text-lg" />
        </>
      )}
      {step === 'code' && (
        <>
          <p className="text-sm text-farm-muted">
            {t('waSentTo')} <b className="whitespace-nowrap">{phone}</b>
          </p>
          <input
            required
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            disabled={busy}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
              setCode(digits);
              if (digits.length === 6 && digits !== code) void check(digits);
            }}
            placeholder="● ● ● ● ● ●"
            aria-label={t('waCode')}
            className="farm-input text-center text-2xl font-bold tracking-[0.3em]"
          />
        </>
      )}
      {step === 'name' && (
        <input required autoFocus minLength={2} maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('namePh')} aria-label={t('namePh')} className="farm-input text-lg" />
      )}
      {step === 'password' && (
        <>
          {answer?.old_password_off && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{t('waOldOff')}</p>}
          <p className="text-sm text-farm-muted">{t('waPassBody')}</p>
          <input required minLength={6} maxLength={128} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t('passwordPh')} aria-label={t('passwordPh')} className="farm-input text-lg" />
        </>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
          {error}
        </div>
      )}
      {busy && step === 'number' && (
        <p role="status" className="text-sm text-farm-muted">
          {t('waSending')}
        </p>
      )}

      <button type="submit" disabled={busy || (step === 'code' && code.length < 6)} className="farm-btn-primary w-full">
        {button}
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
      </button>

      {step === 'number' && (
        <button type="button" onClick={onPassword} className={`${link} w-full`}>
          {t('usePassword')}
        </button>
      )}
      {step === 'code' && (
        <div className="flex gap-2">
          <button type="button" onClick={toNumber} className={link}>
            {t('waOther')}
          </button>
          <button type="button" disabled={wait > 0 || busy} onClick={() => void send()} className={link}>
            {t('waAgain')}
            {wait > 0 && ` (${wait})`}
          </button>
        </div>
      )}
      {step === 'password' && (
        <button type="button" onClick={finish} className={`${link} w-full`}>
          {t('waLater')}
        </button>
      )}
    </form>
  );
}
