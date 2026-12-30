'use client';

// "Register" button of a tournament card + the dialog it opens:
//   1. name / phone / team  →  POST .../register          (a place is held, an SMS code is sent)
//   2. the SMS code         →  POST .../register/verify   (registration confirmed)
// The dialog is rendered in a portal because the card has backdrop-blur, which would otherwise
// trap a position:fixed dialog inside the card.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';

type Step = 'form' | 'code' | 'done';
const RESEND_SECONDS = 60;

const input =
  'w-full rounded-xl bg-[#0b0f17] border border-gray-700 focus:border-cyan-400 outline-none px-4 py-3 text-sm text-white placeholder:text-gray-600';

export default function EventRegisterButton({
  eventId, eventTitle, label, className,
}: { eventId: string; eventTitle: string; label: string; className: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>('form');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [team, setTeam] = useState('');
  const [website, setWebsite] = useState(''); // honeypot: hidden from people, bots fill it
  const [code, setCode] = useState('');
  const [registrationId, setRegistrationId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);

  const base = `/api/gamenet/events/${eventId}/register`;

  async function post(path: string, body: Record<string, unknown>) {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  function close() {
    if (busy) return;
    setOpen(false);
    if (step === 'done') router.refresh(); // show the new capacity
    setStep('form');
    setCode('');
    setError('');
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await post('', { name, phone, teamName: team, website });
      if (!r.ok) return setError(r.data.error ?? 'ثبت‌نام انجام نشد.');
      setRegistrationId(r.data.registration.id);
      setStep('code');
      setCooldown(RESEND_SECONDS);
    } catch {
      setError('اتصال به سرور برقرار نشد.');
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await post('/verify', { phone, registrationId, code });
      if (r.ok) return setStep('done');
      setError(r.data.error ?? 'تأیید انجام نشد.');
      // The place was released (deadline passed / too many wrong codes): start over.
      if (r.status === 410) setStep('form');
    } catch {
      setError('اتصال به سرور برقرار نشد.');
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (busy || cooldown > 0) return;
    setBusy(true);
    setError('');
    try {
      const r = await post('/resend', { phone, registrationId });
      if (!r.ok) {
        setError(r.data.error ?? 'ارسال کد انجام نشد.');
        if (r.status === 410) setStep('form');
        return;
      }
      setCooldown(RESEND_SECONDS);
    } catch {
      setError('اتصال به سرور برقرار نشد.');
    } finally {
      setBusy(false);
    }
  }

  const dialog = open && (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`ثبت‌نام در ${eventTitle}`}
        dir="rtl"
        className="w-full max-w-md rounded-3xl bg-[#121824] border border-gray-800 p-6 sm:p-8 text-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <p className="text-xs text-cyan-400 font-semibold mb-1">ثبت‌نام در رویداد</p>
            <h3 className="text-lg font-bold leading-snug">{eventTitle}</h3>
          </div>
          <button type="button" onClick={close} aria-label="بستن" className="text-2xl leading-none text-gray-400 hover:text-white">×</button>
        </div>

        {step === 'form' && (
          <form onSubmit={submitForm} className="space-y-4">
            <label className="block text-sm text-gray-300">
              نام و نام خانوادگی
              <input className={`${input} mt-1.5`} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoFocus />
            </label>
            <label className="block text-sm text-gray-300">
              شماره موبایل
              <input
                className={`${input} mt-1.5`} dir="ltr" inputMode="tel" placeholder="09123456789"
                value={phone} onChange={(e) => setPhone(e.target.value)} required
              />
              <span className="block text-xs text-gray-500 mt-1">کد تأیید به همین شماره پیامک می‌شود.</span>
            </label>
            <label className="block text-sm text-gray-300">
              نام تیم (اختیاری)
              <input className={`${input} mt-1.5`} value={team} onChange={(e) => setTeam(e.target.value)} maxLength={60} />
            </label>
            {/* honeypot */}
            <input
              tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)}
              style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }}
            />
            {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
            <button disabled={busy} className={`w-full py-3.5 rounded-xl font-extrabold text-sm disabled:opacity-60 ${className}`}>
              {busy ? 'در حال ارسال…' : 'دریافت کد تأیید'}
            </button>
          </form>
        )}

        {step === 'code' && (
          <form onSubmit={submitCode} className="space-y-4">
            <p className="text-sm text-gray-300 leading-relaxed">
              کد تأیید به <span dir="ltr" className="font-mono text-white">{phone}</span> پیامک شد. جای شما در رویداد موقتاً نگه داشته شده است.
            </p>
            <input
              className={`${input} text-center tracking-[0.4em] text-lg font-mono`} dir="ltr" inputMode="numeric"
              autoComplete="one-time-code" placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value)} required autoFocus
            />
            {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
            <button disabled={busy} className={`w-full py-3.5 rounded-xl font-extrabold text-sm disabled:opacity-60 ${className}`}>
              {busy ? 'در حال بررسی…' : 'تأیید ثبت‌نام'}
            </button>
            <div className="flex items-center justify-between text-xs text-gray-400">
              <button type="button" onClick={resend} disabled={busy || cooldown > 0} className="underline disabled:no-underline disabled:opacity-60">
                {cooldown > 0 ? `ارسال دوباره کد (${cooldown} ثانیه)` : 'ارسال دوباره کد'}
              </button>
              <button type="button" onClick={() => { setStep('form'); setError(''); }} className="underline">ویرایش شماره</button>
            </div>
          </form>
        )}

        {step === 'done' && (
          <div className="text-center space-y-4 py-2">
            <div className="mx-auto w-14 h-14 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 flex items-center justify-center text-2xl">✓</div>
            <p className="font-bold">ثبت‌نام شما تأیید شد</p>
            <p className="text-sm text-gray-400 leading-relaxed">منتظر هماهنگی‌های بعدی باشید. اگر پیش‌آمدی داشتید با مجموعه تماس بگیرید.</p>
            <button type="button" onClick={close} className={`w-full py-3.5 rounded-xl font-extrabold text-sm ${className}`}>بستن</button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`w-full py-3.5 rounded-xl font-extrabold text-xs tracking-wider transition-all duration-300 shadow-lg inline-flex items-center justify-center cursor-pointer ${className}`}
      >
        {label}
      </button>
      {dialog && createPortal(dialog, document.body)}
    </>
  );
}
