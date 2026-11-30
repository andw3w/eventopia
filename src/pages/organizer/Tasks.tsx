import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, ListTodo, Pencil, Trash2, ChevronRight, ChevronLeft, CalendarClock, UserPlus, Users, GripVertical } from 'lucide-react';
import type { Task, TaskStatus } from '@/types';
import { useData } from '@/store/data';
import { useCurrentUser } from '@/store/session';
import { useMyEvents, useEventParam } from '@/hooks/useMyEvents';
import { useDevice } from '@/hooks/useMedia';
import { PageHeader, Card, CardHeader, EmptyState, Avatar, Tabs } from '@/components/ui/Misc';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { EventPicker } from '@/components/event/EventPicker';
import { ProgressTrail } from '@/components/event/ProgressTrail';
import { cn, daysUntil, fmtDate, todayYMD, addDaysYMD } from '@/lib/utils';
import { toast } from '@/store/toast';
import { confirm } from '@/store/confirm';
import { addTeamMemberRemote, deleteTaskRemote, loadTasks, loadTeam, saveTaskRemote } from '@/lib/staffApi';

const COLS: { id: TaskStatus; label: string; dot: string }[] = [
  { id: 'todo', label: 'To Do', dot: 'bg-champagne' },
  { id: 'in_progress', label: 'In Progress', dot: 'bg-sage' },
  { id: 'completed', label: 'Completed', dot: 'bg-success' },
];
const PRI = { high: { tone: 'danger', label: 'High' }, medium: { tone: 'warning', label: 'Medium' }, low: { tone: 'neutral', label: 'Low' } } as const;

const schema = z.object({
  title: z.string().trim().min(3, 'Give the task a short title.'),
  description: z.string().optional(),
  eventId: z.string().min(1, 'Choose an event.'),
  assigneeId: z.string().min(1, 'Assign someone.'),
  priority: z.enum(['low', 'medium', 'high']),
  deadline: z.string().min(1, 'Set a deadline.'),
  status: z.enum(['todo', 'in_progress', 'completed']),
});
type V = z.infer<typeof schema>;

export default function Tasks() {
  const me = useCurrentUser()!;
  const mine = useMyEvents();
  const { tasks, team, deleteTask } = useData();
  const { isMobile } = useDevice();
  const [eventId, setEventId] = useEventParam(undefined, true, mine);
  const [assignee, setAssignee] = useState('all');
  const [priority, setPriority] = useState('all');
  const [edit, setEdit] = useState<Task | 'new' | null>(null);
  const [teamOpen, setTeamOpen] = useState(false);
  const [mobileCol, setMobileCol] = useState<TaskStatus>('todo');
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [loadError, setLoadError] = useState(false);

  const ids = useMemo(() => new Set(eventId === 'all' ? mine.map((e) => e.id) : [eventId]), [mine, eventId]);
  const eventKey = useMemo(() => [...ids].sort().join(','), [ids]);
  useEffect(() => {
    let alive = true;
    const eventIds = eventKey ? eventKey.split(',') : [];
    void Promise.all([loadTeam(), ...eventIds.map(loadTasks)]).then(([remoteTeam, ...taskResults]) => {
      if (!alive) return;
      const failed = remoteTeam === null || taskResults.some((result) => result === null);
      setLoadError(failed);
      if (remoteTeam) useData.setState({ team: remoteTeam });
      const loadedTasks = taskResults.flatMap((result) => result ?? []);
      if (loadedTasks.length || taskResults.every((result) => result !== null)) {
        const scope = new Set(eventIds.filter((_, index) => taskResults[index] !== null));
        useData.setState((state) => ({
          tasks: [...state.tasks.filter((task) => !scope.has(task.eventId)), ...loadedTasks],
        }));
      }
    });
    return () => { alive = false; };
  }, [eventKey]);

  const scoped = tasks.filter((t) => ids.has(t.eventId));
  const rows = scoped.filter((t) => (assignee === 'all' || t.assigneeId === assignee) && (priority === 'all' || t.priority === priority));
  const done = scoped.filter((t) => t.status === 'completed').length;

  const move = async (t: Task, status: TaskStatus) => {
    if (t.status === status) return;
    const updated = await saveTaskRemote({ ...t, status });
    if (!updated) { toast.error('Could not update task', 'The database did not confirm the status change.'); return; }
    useData.getState().saveTask(updated, me.id);
    toast.success(`Moved to ${COLS.find((c) => c.id === status)!.label}`, t.title);
  };
  const remove = async (t: Task) => {
    if (!(await confirm({ title: 'Delete task?', message: t.title, confirmLabel: 'Delete', tone: 'danger' }))) return;
    if (await deleteTaskRemote(t.id) !== true) { toast.error('Could not delete task', 'The database did not confirm the deletion.'); return; }
    deleteTask(t.id);
    toast.success('Task deleted');
  };

  if (!mine.length) return <div><PageHeader title="Tasks & Team" /><Card><EmptyState icon={ListTodo} title="No events yet" action={<ButtonLink to="/organizer/events/new">Create event</ButtonLink>} /></Card></div>;

  const column = (col: (typeof COLS)[number]) => {
    const items = rows.filter((t) => t.status === col.id).sort((a, b) => a.deadline.localeCompare(b.deadline) || ['high', 'medium', 'low'].indexOf(a.priority) - ['high', 'medium', 'low'].indexOf(b.priority));
    return (
      <section key={col.id} aria-label={col.label}
        onDragOver={(e) => { e.preventDefault(); setOver(col.id); }} onDragLeave={() => setOver(null)}
        onDrop={(e) => { e.preventDefault(); const t = tasks.find((x) => x.id === e.dataTransfer.getData('text/plain')); if (t) move(t, col.id); setOver(null); setDragging(null); }}
        className={cn('flex min-h-[200px] flex-col rounded-2xl border border-line bg-surface2/50 p-3 transition-colors', over === col.id && 'border-gold bg-brand/5')}>
        {!isMobile && <header className="mb-3 flex items-center gap-2 px-1"><span className={cn('h-2.5 w-2.5 rounded-full', col.dot)} /><h2 className="text-sm font-semibold">{col.label}</h2><span className="rounded-full bg-line/70 px-2 text-xs tabular">{items.length}</span>
          {col.id === 'todo' && <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label="Add task" onClick={() => setEdit('new')}><Plus className="h-4 w-4" /></Button>}</header>}
        <ul className="flex flex-1 flex-col gap-2">
          <AnimatePresence initial={false}>
            {items.map((t) => <TaskCard key={t.id} t={t} showEvent={eventId === 'all'} dragging={dragging === t.id} onDragStart={() => setDragging(t.id)} onDragEnd={() => { setDragging(null); setOver(null); }} onEdit={() => setEdit(t)} onDelete={() => remove(t)} onMove={(s) => move(t, s)} />)}
          </AnimatePresence>
          {!items.length && <li className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-line p-6 text-center text-xs text-muted">{isMobile ? 'Nothing here.' : 'Drop tasks here'}</li>}
        </ul>
      </section>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Operations" title="Tasks & team" description="Plan the work behind each event. Drag cards between columns on desktop, or use the arrow buttons on touch devices."
        actions={<><Button variant="secondary" icon={<Users className="h-4 w-4" />} onClick={() => setTeamOpen(true)}>Team ({team.length})</Button><Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit('new')}>New task</Button></>} />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <EventPicker events={mine} value={eventId} onChange={setEventId} allowAll />
        <div className="grid grid-cols-2 gap-2 lg:flex">
          <Select value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Filter by assignee"><option value="all">Everyone</option>{team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
          <Select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Filter by priority"><option value="all">Any priority</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select>
        </div>
        <div className="lg:ml-auto lg:w-64"><ProgressTrail value={done} max={Math.max(1, scoped.length)} label="Progress" detail={`${done}/${scoped.length} done`} tone="sage" /></div>
      </div>
      {loadError && <p role="alert" className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">Some task or team data could not be loaded from the database. Changes are disabled for those records until the connection is restored.</p>}
      {isMobile ? (
        <>
          <Tabs value={mobileCol} onChange={setMobileCol} layoutId="task-col" className="w-full" items={COLS.map((c) => ({ value: c.id, label: c.label, count: rows.filter((t) => t.status === c.id).length }))} />
          {column(COLS.find((c) => c.id === mobileCol)!)}
        </>
      ) : <div className="grid gap-4 md:grid-cols-3">{COLS.map(column)}</div>}

      {edit && <TaskModal initial={edit === 'new' ? undefined : edit} defaultEvent={eventId !== 'all' ? eventId : mine[0].id} onClose={() => setEdit(null)} onSave={async (v) => {
        const saved = await saveTaskRemote({ ...v, id: edit === 'new' ? undefined : edit.id });
        if (!saved) { toast.error('Could not save task', 'The database did not confirm the change.'); return; }
        useData.getState().saveTask(saved, me.id);
        toast.success(edit === 'new' ? 'Task created' : 'Task updated', v.title);
        setEdit(null);
      }} />}
      <TeamModal open={teamOpen} onClose={() => setTeamOpen(false)} onAdd={async (member) => {
        const saved = await addTeamMemberRemote(member);
        if (!saved) { toast.error('Could not add team member', 'The database did not confirm the change.'); return false; }
        useData.setState((state) => ({ team: [...state.team.filter((item) => item.id !== saved.id), saved] }));
        toast.success('Team member added', saved.name);
        return true;
      }} />
    </div>
  );
}

function TaskCard({ t, showEvent, dragging, onDragStart, onDragEnd, onEdit, onDelete, onMove }: { t: Task; showEvent: boolean; dragging: boolean; onDragStart: () => void; onDragEnd: () => void; onEdit: () => void; onDelete: () => void; onMove: (s: TaskStatus) => void }) {
  const { team, events } = useData();
  const a = team.find((m) => m.id === t.assigneeId);
  const d = daysUntil(t.deadline);
  const idx = COLS.findIndex((c) => c.id === t.status);
  const late = d < 0 && t.status !== 'completed';
  return (
    <motion.li layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: dragging ? 0.4 : 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }}
      draggable onDragStart={(e) => { (e as unknown as React.DragEvent).dataTransfer.setData('text/plain', t.id); onDragStart(); }} onDragEnd={onDragEnd}
      className={cn('group rounded-xl border bg-surface p-3 shadow-soft', late ? 'border-danger/40' : 'border-line')}>
      <div className="flex items-start gap-2">
        <GripVertical className="mt-0.5 hidden h-4 w-4 shrink-0 cursor-grab text-muted/60 md:block" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className={cn('text-sm font-semibold', t.status === 'completed' && 'text-muted line-through')}>{t.title}</p>
          {showEvent && <p className="truncate text-xs text-muted">{events.find((e) => e.id === t.eventId)?.title}</p>}
          {t.description && <p className="mt-1 line-clamp-2 text-xs text-muted">{t.description}</p>}
        </div>
        <div className="flex shrink-0 opacity-100 can-hover:opacity-0 can-hover:group-hover:opacity-100 can-hover:group-focus-within:opacity-100">
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${t.title}`} onClick={onEdit}><Pencil className="h-3.5 w-3.5" /></Button>
          <Button variant="ghost" size="icon-sm" aria-label={`Delete ${t.title}`} onClick={onDelete}><Trash2 className="h-3.5 w-3.5" /></Button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Badge tone={PRI[t.priority].tone}>{PRI[t.priority].label}</Badge>
        <Badge tone={late ? 'danger' : d <= 1 && t.status !== 'completed' ? 'warning' : 'neutral'}><CalendarClock className="h-3 w-3" />{late ? `${-d}d overdue` : fmtDate(t.deadline, 'MMM d')}</Badge>
        <span className="ml-auto flex items-center gap-1.5" title={a?.name}><Avatar name={a?.name ?? '?'} size={22} /><span className="max-w-[6rem] truncate text-xs text-muted">{a?.name.split(' ')[0] ?? 'Unassigned'}</span></span>
      </div>
      <div className="mt-2 flex justify-between border-t border-line/60 pt-2">
        <Button variant="ghost" size="sm" disabled={idx === 0} onClick={() => onMove(COLS[idx - 1].id)} aria-label="Move left"><ChevronLeft className="h-4 w-4" />{idx > 0 ? COLS[idx - 1].label : ''}</Button>
        <Button variant="ghost" size="sm" disabled={idx === 2} onClick={() => onMove(COLS[idx + 1].id)} aria-label="Move right">{idx < 2 ? COLS[idx + 1].label : ''}<ChevronRight className="h-4 w-4" /></Button>
      </div>
    </motion.li>
  );
}

function TaskModal({ initial, defaultEvent, onClose, onSave }: { initial?: Task; defaultEvent: string; onClose: () => void; onSave: (v: V) => void | Promise<void> }) {
  const mine = useMyEvents();
  const team = useData((s) => s.team);
  const { register, handleSubmit, formState: { errors } } = useForm<V>({ resolver: zodResolver(schema), defaultValues: { title: initial?.title ?? '', description: initial?.description ?? '', eventId: initial?.eventId ?? defaultEvent, assigneeId: initial?.assigneeId ?? team[0]?.id ?? '', priority: initial?.priority ?? 'medium', deadline: initial?.deadline ?? addDaysYMD(todayYMD(), 3), status: initial?.status ?? 'todo' } });
  return (
    <Modal open onClose={onClose} title={initial ? 'Edit task' : 'New task'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="task-form">{initial ? 'Save' : 'Create task'}</Button></>}>
      <form id="task-form" className="grid gap-4 sm:grid-cols-2" onSubmit={handleSubmit(onSave)} noValidate>
        <Field label="Title" required error={errors.title?.message} className="sm:col-span-2"><Input {...register('title')} invalid={!!errors.title} autoFocus /></Field>
        <Field label="Details" className="sm:col-span-2"><Textarea rows={3} {...register('description')} /></Field>
        <Field label="Event" required error={errors.eventId?.message} className="sm:col-span-2"><Select {...register('eventId')}>{mine.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</Select></Field>
        <Field label="Assignee" required error={errors.assigneeId?.message}><Select {...register('assigneeId')}>{team.map((m) => <option key={m.id} value={m.id}>{m.name} — {m.role}</option>)}</Select></Field>
        <Field label="Priority"><Select {...register('priority')}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select></Field>
        <Field label="Deadline" required error={errors.deadline?.message}><Input type="date" {...register('deadline')} invalid={!!errors.deadline} /></Field>
        <Field label="Status"><Select {...register('status')}>{COLS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></Field>
      </form>
    </Modal>
  );
}

function TeamModal({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (m: { name: string; role: string; email: string }) => Promise<boolean> }) {
  const { team, tasks } = useData();
  const [f, setF] = useState({ name: '', role: '', email: '' });
  const valid = f.name.trim().length > 1 && f.role.trim() && /\S+@\S+\.\S+/.test(f.email);
  return (
    <Modal open={open} onClose={onClose} title="Event team" description="Members you can assign tasks to. Adding a member stores their contact details; it does not send an invitation.">
      <ul className="divide-y divide-line/70">
        {team.map((m) => { const open = tasks.filter((t) => t.assigneeId === m.id && t.status !== 'completed').length; return (
          <li key={m.id} className="flex items-center gap-3 py-2.5"><Avatar name={m.name} size={36} /><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{m.name}</p><p className="truncate text-xs text-muted">{m.role} · {m.email}</p></div><Badge tone={open > 3 ? 'warning' : 'neutral'}>{open} open</Badge></li>); })}
      </ul>
      <form className="mt-4 grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-3" onSubmit={async (e) => { e.preventDefault(); if (!valid) return toast.error('Fill in name, role and a valid email'); if (await onAdd({ name: f.name.trim(), role: f.role.trim(), email: f.email.trim() })) setF({ name: '', role: '', email: '' }); }}>
        <CardHeader className="p-0 sm:col-span-3" icon={UserPlus} title="Add member" />
        <Input placeholder="Full name" aria-label="Full name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Input placeholder="Role" aria-label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} />
        <Input placeholder="Email" aria-label="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <Button type="submit" className="sm:col-span-3" disabled={!valid}>Add to team</Button>
      </form>
    </Modal>
  );
}
