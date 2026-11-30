import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, MailCheck, KeyRound, CheckCircle2 } from 'lucide-react';
import { z } from 'zod';
import { AuthLayout } from './AuthLayout';
import { Field, Input, PasswordInput } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { toast } from '@/store/toast';
import { useSeo } from '@/hooks/useSeo';
import { backendRequest } from '@/lib/backend';

type RecoveryToken = { access_token?: string; token_hash?: string };
type Step = 'email' | 'sent' | 'reset' | 'done';
const sentSchema = z.object({ sent: z.boolean() });
const updatedSchema = z.object({ updated: z.boolean() });

export default function ForgotPassword() {
  const [step, setStep] = useState<Step>('email');
  useSeo({ title: 'Reset your password' });
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [recoveryToken, setRecoveryToken] = useState<RecoveryToken | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const query = new URLSearchParams(window.location.search);
    const token: RecoveryToken = {
      access_token: hash.get('access_token') ?? undefined,
      token_hash: query.get('token_hash') ?? hash.get('token_hash') ?? undefined,
    };
    const errorDescription = hash.get('error_description') ?? query.get('error_description');
    if (errorDescription) setErr(errorDescription);
    if (token.access_token || token.token_hash) {
      setRecoveryToken(token);
      setStep('reset');
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!/^\S+@\S+\.\S+$/.test(email)) return setErr('Enter a valid email address.');

    setBusy(true);
    try {
      await backendRequest('/api/auth/password-reset', sentSchema, {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setStep('sent');
      toast.success('Reset email requested', 'Check your inbox for a password recovery link.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not request a password reset.');
    } finally {
      setBusy(false);
    }
  };

  const reset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (pw.length < 8 || !/[0-9]/.test(pw)) return setErr('Use at least 8 characters and include a number.');
    if (!recoveryToken) return setErr('This recovery link is invalid. Request a new one.');

    setBusy(true);
    try {
      await backendRequest('/api/auth/password-reset/complete', updatedSchema, {
        method: 'POST',
        body: JSON.stringify({ ...recoveryToken, password: pw }),
      });
      setStep('done');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Could not update the password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout back={{ to: '/login', label: 'Sign in' }} title="Reset your password" subtitle="We’ll help you get back to your events." footer={<Link to="/login" className="inline-flex items-center gap-1 font-semibold text-gold-ink hover:underline"><ArrowLeft className="h-4 w-4" />Back to sign in</Link>}>
      <AnimatePresence mode="wait">
        {step === 'email' && (
          <motion.form key="email" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} onSubmit={send} noValidate className="space-y-4">
            <Field label="Account email" htmlFor="fp-email" error={err ?? undefined}><Input id="fp-email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} invalid={!!err} placeholder="you@company.com" /></Field>
            <Button type="submit" size="lg" className="w-full" loading={busy} loadingText="Sending link…">Send reset link</Button>
            <p className="text-xs text-muted">If an account exists for that email, Supabase Auth will send a recovery link.</p>
          </motion.form>
        )}
        {step === 'sent' && (
          <motion.div key="sent" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} className="rounded-3xl border border-success/30 bg-success/5 p-6 text-center">
            <MailCheck className="mx-auto h-10 w-10 text-success" />
            <p className="mt-3 font-display text-xl font-semibold">Check your email</p>
            <p className="mt-1 text-sm text-muted">If <strong>{email}</strong> has an account, a password recovery link is on its way.</p>
            {err && <p role="alert" className="mt-3 text-sm text-danger">{err}</p>}
          </motion.div>
        )}
        {step === 'reset' && (
          <motion.form key="reset" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} onSubmit={reset} noValidate className="space-y-4">
            {err && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{err}</p>}
            <Field label="New password" htmlFor="fp-pw" hint="At least 8 characters and one number."><PasswordInput id="fp-pw" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" invalid={!!err} /></Field>
            <Button type="submit" size="lg" className="w-full" loading={busy} loadingText="Updating…" icon={<KeyRound className="h-4 w-4" />}>Update password</Button>
          </motion.form>
        )}
        {step === 'done' && (
          <motion.div key="done" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="rounded-3xl border border-success/30 bg-success/5 p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
            <p className="mt-3 font-display text-xl font-semibold">Password updated</p>
            <p className="mt-1 text-sm text-muted">Use your new password next time you sign in.</p>
            <Button className="mt-5 w-full" onClick={() => { window.location.assign('/login'); }}>Go to sign in</Button>
          </motion.div>
        )}
      </AnimatePresence>
    </AuthLayout>
  );
}
