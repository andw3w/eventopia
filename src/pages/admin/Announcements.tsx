import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Mail, Megaphone, Pencil, Plus, RotateCcw, Send, Trash2 } from 'lucide-react';
import type { Announcement, MessageTemplate } from '@/types';
import { useData } from '@/store/data';
import { useCurrentUser } from '@/store/session';
import { confirm } from '@/store/confirm';
import { toast } from '@/store/toast';
import { PageHeader, EmptyState, Tabs } from '@/components/ui/Misc';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Textarea, Select } from '@/components/ui/Field';
import { fmtDate, relTime } from '@/lib/utils';
import { Pill, ReadOnlyNote, can } from './kit';
import { DEFAULT_TEMPLATES } from '@/lib/mail';
import {
  deleteAdminAnnouncement, saveAdminAnnouncement, saveAdminTemplate, sendAdminAnnouncement,
} from '@/lib/adminApi';

const AUD: Record<Announcement['audience'], string> = { all: 'All staff', organizers: 'Organizers', admins: 'Admins' };

/** Notifications: platform announcements (draft → send to in-app inboxes) and the email templates guests receive. */
export default function Announcements() {
  const me = useCurrentUser()!;
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') === 'templates' ? 'templates' : 'announcements';
  return (
    <div className="mx-auto max-w-[1100px]">
      <PageHeader eyebrow="Communication" title="Notifications" description="Announcements reach organizers and admins in their notification centre. Templates shape the (simulated) emails guests receive." />
      <ReadOnlyNote me={me} need="communicate" />
      <Tabs value={tab} onChange={(v) => setSp(v === 'templates' ? { tab: 'templates' } : {})} label="Notification sections" layoutId="ann-tabs" items={[{ value: 'announcements', label: 'Announcements' }, { value: 'templates', label: 'Email templates' }]} />
      <div className="mt-5">{tab === 'announcements' ? <AnnouncementList /> : <Templates />}</div>
    </div>
  );
}

function AnnouncementList() {
  const me = useCurrentUser()!;
  const list = useData((s) => s.announcements);
  const [edit, setEdit] = useState<Partial<Announcement> | null>(null);
  const [tried, setTried] = useState(false);
  const editable = can(me, 'communicate');

  const save = async (andSend: boolean) => {
    setTried(true);
    if (!edit || !edit.title?.trim() || !edit.body?.trim()) return;
    const saved = await saveAdminAnnouncement({
      id: edit.id,
      title: edit.title.trim(),
      body: edit.body.trim(),
      audience: edit.audience ?? 'organizers',
      // Editing a scheduled announcement must not silently downgrade it.
      status: edit.id ? (edit.status ?? 'draft') : 'draft',
    });
    if (!saved) { toast.error('Could not save announcement', 'The database did not confirm the change.'); return; }
    useData.setState((state) => ({ announcements: [saved, ...state.announcements.filter((item) => item.id !== saved.id)] }));
    if (andSend) await doSend(saved.id, saved.title, true); else toast.success('Draft saved');
    setEdit(null);
  };
  const doSend = async (id: string, title: string, skipConfirm = false) => {
    if (!skipConfirm && !(await confirm({ title: `Send “${title}”?`, message: 'It will appear in every recipient’s notification centre. This can’t be unsent.', confirmLabel: 'Send now' }))) return;
    const result = await sendAdminAnnouncement(id);
    if (!result) { toast.error('Could not send announcement', 'The database did not confirm delivery.'); return; }
    useData.setState((state) => ({ announcements: state.announcements.map((item) => item.id === id ? result.announcement : item) }));
    toast.success(`Sent to ${result.delivered} ${result.delivered === 1 ? 'person' : 'people'}`);
  };
  const del = async (a: Announcement) => {
    if (!(await confirm({ title: `Delete “${a.title}”?`, message: a.status === 'sent' ? 'Already-delivered notifications stay in inboxes.' : 'This draft will be removed.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    if (await deleteAdminAnnouncement(a.id) !== true) { toast.error('Could not delete announcement', 'The database did not confirm the deletion.'); return; }
    useData.setState((state) => ({ announcements: state.announcements.filter((item) => item.id !== a.id) }));
    toast.success('Announcement deleted');
  };

  return (
    <>
      {editable && <Button variant="lime" icon={<Plus className="h-4 w-4" />} onClick={() => { setEdit({ audience: 'organizers' }); setTried(false); }}>New announcement</Button>}
      <ul className="mt-4 space-y-3">
        {list.length === 0 && <li><EmptyState icon={Megaphone} title="No announcements" message="Write one to reach organizers and admins in-app." className="rounded-[22px] border border-ink/10 bg-surface/80" /></li>}
        {list.map((a) => (
          <li key={a.id} className="rounded-[22px] border border-ink/10 bg-surface/80 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2"><Pill tone={a.status === 'sent' ? 'success' : 'champagne'}>{a.status === 'sent' ? 'Sent' : 'Draft'}</Pill><Pill tone="muted">{AUD[a.audience]}</Pill><span className="text-xs text-muted">{a.sentAt ? `sent ${fmtDate(a.sentAt, 'MMM d, HH:mm')}` : `created ${relTime(a.createdAt)}`}</span></p>
                <h3 className="mt-2 font-bold text-ink">{a.title}</h3>
                <p className="mt-1 whitespace-pre-line text-sm text-ink/80">{a.body}</p>
              </div>
              {editable && (
                <div className="flex shrink-0 gap-1.5">
                  {a.status !== 'sent' && <Button size="sm" variant="lime" icon={<Send className="h-4 w-4" />} onClick={() => doSend(a.id, a.title)}>Send</Button>}
                  {a.status !== 'sent' && <Button size="sm" variant="ghost" onClick={() => { setEdit(a); setTried(false); }} aria-label={`Edit ${a.title}`}><Pencil className="h-4 w-4" /></Button>}
                  <Button size="sm" variant="ghost" onClick={() => del(a)} aria-label={`Delete ${a.title}`}><Trash2 className="h-4 w-4" /></Button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit announcement' : 'New announcement'} size="md"
        footer={<><Button variant="secondary" onClick={() => save(false)}>Save draft</Button><Button variant="lime" icon={<Send className="h-4 w-4" />} onClick={() => save(true)}>Send now</Button></>}>
        {edit && (
          <div className="space-y-4">
            <Field label="Title" htmlFor="an-t" required error={tried && !edit.title?.trim() ? 'Add a title.' : undefined}><Input id="an-t" value={edit.title ?? ''} maxLength={90} invalid={tried && !edit.title?.trim()} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
            <Field label="Message" htmlFor="an-b" required error={tried && !edit.body?.trim() ? 'Write a message.' : undefined}><Textarea id="an-b" rows={5} value={edit.body ?? ''} invalid={tried && !edit.body?.trim()} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></Field>
            <Field label="Audience" htmlFor="an-a"><Select id="an-a" value={edit.audience ?? 'organizers'} onChange={(e) => setEdit({ ...edit, audience: e.target.value as Announcement['audience'] })}>{Object.entries(AUD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <p className="text-xs text-muted">Guests have no accounts, so announcements go to staff only. Guests are contacted per event through their invitation emails.</p>
          </div>
        )}
      </Modal>
    </>
  );
}

const SAMPLE: Record<string, string> = { name: 'Alex', event: 'Annual Team Appreciation Evening', date: 'Friday 5 December', link: 'https://eventopia.app/rsvp/…', organizer: 'Theo Laurent', expires: 'Thursday 4 December', time: '7:00 PM', venue: 'The Glasshouse', reference: 'EVT-7KQ2MX' };
const fill = (t: string) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => SAMPLE[k] ?? `{{${k}}}`);

function Templates() {
  const me = useCurrentUser()!;
  const templates = useData((s) => s.templates);
  // The API identifies templates by `kind`; seeded ones use `tpl-*` ids. Key the
  // selection by `kind` so it survives the store being replaced by API rows.
  const [selId, setSelId] = useState(templates[0]?.kind);
  const sel = templates.find((t) => t.kind === selId) ?? templates[0];
  const [draft, setDraft] = useState<MessageTemplate | undefined>(sel);
  useEffect(() => { if (sel) setDraft(sel); }, [sel]);
  const editable = can(me, 'communicate');
  const dirty = !!draft && !!sel && (draft.subject !== sel.subject || draft.body !== sel.body);

  const save = async () => {
    if (!draft) return;
    if (!draft.subject.trim() || !draft.body.trim()) return toast.error('Subject and body are required');
    const saved = await saveAdminTemplate(draft);
    if (!saved) return toast.error('Could not save template', 'The database did not confirm the change.');
    useData.setState((state) => ({ templates: state.templates.map((template) => template.kind === saved.kind ? saved : template) }));
    setSelId(saved.kind);
    setDraft(saved);
    toast.success('Template saved');
  };
  const reset = async () => {
    if (!sel || !(await confirm({ title: `Restore the default “${sel.name}”?`, message: 'Your edits to this template will be lost.', confirmLabel: 'Restore default', tone: 'danger' }))) return;
    const defaults = DEFAULT_TEMPLATES.find((template) => template.kind === sel.kind);
    if (!defaults) return toast.error('Default template is unavailable');
    const saved = await saveAdminTemplate({ ...defaults, updatedAt: new Date().toISOString() });
    if (!saved) return toast.error('Could not restore template', 'The database did not confirm the change.');
    useData.setState((state) => ({ templates: state.templates.map((template) => template.kind === saved.kind ? saved : template) }));
    setDraft(saved);
    toast.success('Default restored');
  };

  if (!templates.length) return <EmptyState icon={Mail} title="No templates" />;
  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <ul className="space-y-1.5" aria-label="Templates">
        {templates.map((t) => (
          <li key={t.kind}><button type="button" onClick={async () => { if (dirty && !(await confirm({ title: 'Discard unsaved changes?', message: 'Your edits to this template haven’t been saved.', confirmLabel: 'Discard', tone: 'danger' }))) return; setSelId(t.kind); }} aria-current={t.kind === selId}
            className={`w-full rounded-2xl border p-3 text-left transition ${t.kind === selId ? 'border-champagne bg-champagne/10' : 'border-ink/10 bg-surface/80 hover:border-ink/25'}`}>
            <span className="block text-sm font-bold text-ink">{t.name}</span><span className="text-xs text-muted">edited {relTime(t.updatedAt)}</span>
          </button></li>
        ))}
      </ul>
      {draft && (
        <div className="grid gap-4 xl:grid-cols-2">
          <div className="space-y-4 rounded-[22px] border border-ink/10 bg-surface/80 p-5">
            <Field label="Subject" htmlFor="tp-s"><Input id="tp-s" value={draft.subject} disabled={!editable} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} /></Field>
            <Field label="Body" htmlFor="tp-b" hint="Placeholders: {{name}} {{event}} {{date}} {{time}} {{venue}} {{organizer}} {{link}} {{reference}} {{expires}}"><Textarea id="tp-b" rows={11} value={draft.body} disabled={!editable} onChange={(e) => setDraft({ ...draft, body: e.target.value })} className="font-mono text-[0.82rem]" /></Field>
            {editable && <div className="flex flex-wrap gap-2"><Button variant="lime" onClick={save} disabled={!dirty}>Save template</Button><Button variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={reset}>Restore default</Button></div>}
          </div>
          <div className="rounded-[22px] border border-ink/10 bg-ivory p-5 text-forest" aria-label="Preview">
            <p className="text-[0.65rem] font-bold uppercase tracking-[0.18em] text-forest/60">Preview with sample data</p>
            <p className="mt-3 border-b border-forest/15 pb-3 font-bold">{fill(draft.subject)}</p>
            <p className="mt-3 whitespace-pre-line text-sm leading-relaxed">{fill(draft.body)}</p>
          </div>
        </div>
      )}
    </div>
  );
}
