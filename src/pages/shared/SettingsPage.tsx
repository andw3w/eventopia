import { useEffect, useState } from 'react';
import { Camera, Download, Moon, Monitor, RotateCcw, Sun, Type, Contrast, Wind, Database, ShieldCheck, Save, Trash2, Rows3 } from 'lucide-react';
import type { Role } from '@/types';
import { useData } from '@/store/data';
import { useCurrentUser, useSession } from '@/store/session';
import { useUI, type Theme } from '@/store/ui';
import { PageHeader, Card, CardHeader, Avatar } from '@/components/ui/Misc';
import { Button } from '@/components/ui/Button';
import { Field, Input, Switch, Textarea, PasswordInput } from '@/components/ui/Field';
import { confirm } from '@/store/confirm';
import { toast } from '@/store/toast';
import { cn, compressImage, downloadText } from '@/lib/utils';
import { ROLE_LABEL } from '@/layouts/nav';
import { backendRequest } from '@/lib/backend';
import { z } from 'zod';

const PREFS_KEY = 'eventopia:prefs';
type Prefs = { inApp: boolean; reminders: boolean; digest: boolean; autoApprove: boolean; showCapacity: boolean };
const loadPrefs = (): Prefs => { try { return { inApp: true, reminders: true, digest: false, autoApprove: false, showCapacity: true, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return { inApp: true, reminders: true, digest: false, autoApprove: false, showCapacity: true }; } };

export function AppearanceCard() {
  const { theme, textScale, highContrast, reduceMotion, density, set } = useUI();
  return (
    <Card>
      <CardHeader icon={Monitor} title="Appearance & accessibility" subtitle="Saved in this browser only" />
      <div className="space-y-6 p-5 sm:p-6">
        <div>
          <p className="mb-2 text-sm font-medium">Theme</p>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Theme">
            {([['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', Monitor]] as [Theme, string, typeof Sun][]).map(([v, l, I]) => (
              <button key={v} role="radio" aria-checked={theme === v} onClick={() => set({ theme: v })} className={cn('flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-xl border text-sm font-semibold', theme === v ? 'border-gold bg-brand/10 text-gold-ink' : 'border-line')}><I className="h-5 w-5" />{l}</button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">System follows your device’s light or dark setting.</p>
        </div>
        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-medium"><Type className="h-4 w-4" />Text size</p>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Text size">
            {([['md', 'Default', 'text-sm'], ['lg', 'Large', 'text-base'], ['xl', 'Extra large', 'text-lg']] as const).map(([v, l, c]) => (
              <button key={v} role="radio" aria-checked={textScale === v} onClick={() => set({ textScale: v })} className={cn('min-h-[52px] rounded-xl border font-semibold', c, textScale === v ? 'border-gold bg-brand/10 text-gold-ink' : 'border-line')}>{l}</button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-medium"><Rows3 className="h-4 w-4" />Dashboard density</p>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Dashboard density">
            {([['comfortable', 'Comfortable', 'Roomier cards & rows'], ['compact', 'Compact', 'More on screen']] as const).map(([v, l, d]) => (
              <button key={v} role="radio" aria-checked={density === v} onClick={() => set({ density: v })} className={cn('flex min-h-[56px] flex-col items-center justify-center rounded-xl border px-2 text-sm font-semibold', density === v ? 'border-gold bg-brand/10 text-gold-ink' : 'border-line')}>{l}<span className="text-[0.7rem] font-normal text-muted">{d}</span></button>
            ))}
          </div>
        </div>
        <Switch checked={highContrast} onChange={(v) => set({ highContrast: v })} label={<span className="inline-flex items-center gap-2"><Contrast className="h-4 w-4" />High contrast</span>} description="Stronger text and borders for projectors and low-vision users." />
        <Switch checked={reduceMotion} onChange={(v) => set({ reduceMotion: v })} label={<span className="inline-flex items-center gap-2"><Wind className="h-4 w-4" />Reduce motion</span>} description="Removes movement: page and card transitions, count-ups, chart reveals and decorative effects become instant or simple fades. Status feedback stays visible. Your system’s reduced-motion setting is always respected." />
      </div>
    </Card>
  );
}

export function DataCard() {
  const resetWorkspace = useData((s) => s.resetWorkspace);
  const [usage, setUsage] = useState('…');
  useEffect(() => {
    let total = 0;
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith('eventopia')) total += (localStorage.getItem(k) ?? '').length; } } catch { /* ignore */ }
    setUsage(`${(total / 1024).toFixed(0)} KB`);
  }, []);
  return (
    <Card>
      <CardHeader icon={Database} title="Local data" subtitle={`About ${usage} stored locally in this browser`} />
      <div className="space-y-4 p-5 sm:p-6">
        <p className="flex gap-2 rounded-xl bg-surface2 p-3 text-xs leading-relaxed text-muted"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />Staff credentials are managed by Supabase Auth. Some workspace records and preferences are still stored locally in this browser.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => { const s = useData.getState(); const { users, events, registrations, venues, reservations, expenses, tasks, evaluationForms, evaluationResponses, certificateTemplates } = s; downloadText('eventopia-data.json', JSON.stringify({ users: users.map(({ password: _p, passwordHash: _h, passwordSalt: _s, passwordIter: _i, ...u }) => u), events: events.map((e) => ({ ...e, poster: e.poster ? '[image]' : null })), registrations, venues, reservations, expenses: expenses.map((x) => ({ ...x, receipt: x.receipt ? '[image]' : null })), tasks, evaluationForms, evaluationResponses, certificateTemplates }, null, 2), 'application/json'); }}>Export JSON</Button>
          <Button variant="danger" icon={<RotateCcw className="h-4 w-4" />} onClick={async () => { if (await confirm({ title: 'Clear this workspace?', message: 'This removes locally stored workspace records. You can sign in again to restore your staff profile.', confirmLabel: 'Clear workspace', tone: 'danger' })) { resetWorkspace(); await useSession.getState().logout().catch((error) => toast.error('Server sign-out failed', error instanceof Error ? error.message : 'Try again when the API is available.')); window.location.assign('/login'); } }}>Clear workspace</Button>
        </div>
      </div>
    </Card>
  );
}

export function ProfileCard() {
  const me = useCurrentUser()!;
  const updateUser = useData((s) => s.updateUser);
  const [f, setF] = useState({ name: me.name, phone: me.phone ?? '', department: me.department, bio: me.bio ?? '' });
  const [pw, setPw] = useState({ current: '', next: '' });
  const [err, setErr] = useState<Record<string, string>>({});
  const [savingProfile, setSavingProfile] = useState(false);
  const save = async () => {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 3) e.name = 'Enter your full name.';
    if (f.phone && !/^[0-9 +()-]{7,}$/.test(f.phone)) e.phone = 'Enter a valid phone number.';
    setErr(e);
    if (Object.keys(e).length) return;
    if (!me.authUserId) { toast.error('Profile is not linked to the database', 'Sign in again before saving.'); return; }
    setSavingProfile(true);
    try {
      await backendRequest('/api/me', z.object({ id: z.string() }), {
        method: 'PATCH',
        body: JSON.stringify({ name: f.name.trim(), phone: f.phone || null, department: f.department, bio: f.bio }),
      });
      updateUser(me.id, { name: f.name.trim(), phone: f.phone, department: f.department, bio: f.bio });
      toast.success('Profile saved');
    } catch (error) {
      toast.error('Could not save profile', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSavingProfile(false);
    }
  };
  const changePw = async () => {
    const errors: Record<string, string> = {};
    if (!pw.current) errors.current = 'Enter your current password.';
    if (pw.next.length < 8 || !/[0-9]/.test(pw.next)) errors.next = 'Use at least 8 characters and include a number.';
    if (!me.authUserId) errors.current = 'This account is not linked to Supabase Auth.';
    setErr(errors);
    if (Object.keys(errors).length) return;

    try {
      await backendRequest('/api/auth/password/change', z.object({ updated: z.boolean() }), {
        method: 'POST',
        body: JSON.stringify({ current_password: pw.current, new_password: pw.next }),
      });
      setPw({ current: '', next: '' });
      setErr({});
      toast.success('Password updated', 'Your password is secured by Supabase Auth.');
    } catch (error) {
      setErr({ current: error instanceof Error ? error.message : 'Could not update the password.' });
    }
  };
  return (
    <Card>
      <CardHeader title="Profile" subtitle={ROLE_LABEL[me.role]} />
      <div className="space-y-5 p-5 sm:p-6">
        <div className="flex items-center gap-4">
          <div className="relative">
            <Avatar name={me.name} src={me.avatar} size={72} />
            <label className="absolute -bottom-1 -right-1 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border-2 border-surface bg-brand text-brand-ink focus-within:ring-4 focus-within:ring-lime/50" title="Upload photo">
              <Camera className="h-4 w-4" /><span className="sr-only">Upload profile photo</span>
              <input type="file" accept="image/*" className="sr-only" onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  if (!me.authUserId) throw new Error('Sign in again before saving profile changes.');
                  const avatar = await compressImage(file, 240, 0.8);
                  await backendRequest('/api/me', z.object({ id: z.string() }), { method: 'PATCH', body: JSON.stringify({ avatar }) });
                  updateUser(me.id, { avatar });
                  toast.success('Photo updated');
                } catch (error) {
                  toast.error('Could not update photo', error instanceof Error ? error.message : 'Please try again.');
                }
              }} />
            </label>
          </div>
          <div className="min-w-0"><p className="truncate font-semibold">{me.email}</p>{me.studentId && <p className="text-sm text-muted">Student ID {me.studentId}</p>}{me.avatar && <button onClick={async () => {
            try {
              await backendRequest('/api/me', z.object({ id: z.string() }), { method: 'PATCH', body: JSON.stringify({ avatar: null }) });
              updateUser(me.id, { avatar: null });
              toast.success('Photo removed');
            } catch (error) {
              toast.error('Could not remove photo', error instanceof Error ? error.message : 'Please try again.');
            }
          }} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-danger"><Trash2 className="h-3 w-3" />Remove photo</button>}</div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="pf-name" error={err.name}><Input id="pf-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} invalid={!!err.name} /></Field>
          <Field label="Phone" htmlFor="pf-phone" error={err.phone}><Input id="pf-phone" type="tel" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} invalid={!!err.phone} /></Field>
          <Field label="College / Office" htmlFor="pf-dept" className="sm:col-span-2"><Input id="pf-dept" value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })} /></Field>
          <Field label="Short bio" htmlFor="pf-bio" className="sm:col-span-2"><Textarea id="pf-bio" value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} rows={3} /></Field>
        </div>
        <Button icon={<Save className="h-4 w-4" />} loading={savingProfile} disabled={savingProfile} onClick={() => { void save(); }}>Save profile</Button>
        <div className="divider pt-5">
          <p className="mb-3 text-sm font-semibold">Change password</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Current password" htmlFor="pf-cur" error={err.current}><PasswordInput id="pf-cur" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" /></Field>
            <Field label="New password" htmlFor="pf-new" error={err.next}><PasswordInput id="pf-new" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" /></Field>
          </div>
          <Button variant="secondary" className="mt-3" onClick={changePw}>Update password</Button>
        </div>
      </div>
    </Card>
  );
}

export function PrefsCard({ role }: { role: Role }) {
  const [p, setP] = useState<Prefs>(loadPrefs);
  const upd = (patch: Partial<Prefs>) => { const n = { ...p, ...patch }; setP(n); localStorage.setItem(PREFS_KEY, JSON.stringify(n)); toast.success('Preference saved'); };
  return (
    <Card>
      <CardHeader title="Notifications & defaults" subtitle="Simulated preferences" />
      <div className="divide-y divide-line/70 px-5 sm:px-6">
        <div className="py-3"><Switch checked={p.inApp} onChange={(v) => upd({ inApp: v })} label="In-app notifications" description="Show the unread badge and dropdown." /></div>
        <div className="py-3"><Switch checked={p.reminders} onChange={(v) => upd({ reminders: v })} label="Event reminders" description="Remind me about upcoming events I’m part of." /></div>
        <div className="py-3"><Switch checked={p.digest} onChange={(v) => upd({ digest: v })} label="Weekly email digest" description="Simulated — no emails are actually sent." /></div>
        {role !== 'participant' && <div className="py-3"><Switch checked={p.autoApprove} onChange={(v) => upd({ autoApprove: v })} label="Default to auto-approval" description="New events start without the approval requirement." /></div>}
        {role === 'admin' && <div className="py-3"><Switch checked={p.showCapacity} onChange={(v) => upd({ showCapacity: v })} label="Show capacity warnings platform-wide" description="Flag events above 90% of venue capacity." /></div>}
      </div>
    </Card>
  );
}

export default function SettingsPage({ role }: { role: Role }) {
  return (
    <div>
      <PageHeader eyebrow="Settings" title="Settings" description="Personal details, appearance, accessibility and local workspace data." />
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="space-y-5"><ProfileCard /><PrefsCard role={role} /></div>
        <div className="space-y-5"><AppearanceCard /><DataCard /></div>
      </div>
    </div>
  );
}
