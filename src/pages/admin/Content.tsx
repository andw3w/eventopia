import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Star } from 'lucide-react';
import { EVENT_CATEGORIES, type EventCategory } from '@/types';
import { useData } from '@/store/data';
import { useCurrentUser } from '@/store/session';
import { toast } from '@/store/toast';
import { PageHeader } from '@/components/ui/Misc';
import { Button } from '@/components/ui/Button';
import { Field, Input, Textarea, Switch } from '@/components/ui/Field';
import { isUpcoming } from '@/lib/selectors';
import { eventPhoto, photoSrc } from '@/lib/eventImages';
import { cn, fmtDate } from '@/lib/utils';
import { Panel, PanelTitle, ReadOnlyNote, can } from './kit';
import { saveAdminPlatform, setAdminEventFeatured } from '@/lib/adminApi';

const MAX_FEATURED = 5;

/** Landing content: hero copy, featured events (drive the landing stack and "Featured" section) and public categories. */
export default function Content() {
  const me = useCurrentUser();
  const p = useData((s) => s.platform[0]);
  const events = useData((s) => s.events);
  const editable = can(me, 'settings');
  const [eyebrow, setEyebrow] = useState(p?.heroEyebrow ?? '');
  const [subtitle, setSubtitle] = useState(p?.heroSubtitle ?? '');
  useEffect(() => { setEyebrow(p?.heroEyebrow ?? ''); setSubtitle(p?.heroSubtitle ?? ''); }, [p?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = events.filter((e) => e.status === 'published' && isUpcoming(e));
  const featured = live.filter((e) => e.featured);
  const dirty = !!p && (eyebrow !== p.heroEyebrow || subtitle !== p.heroSubtitle);

  const saveHero = async () => {
    if (subtitle.trim().length < 20) return toast.error('Subtitle is too short', 'Write at least 20 characters.');
    if (!p) return toast.error('Platform settings have not loaded', 'Refresh the page after the database connection is restored.');
    const saved = await saveAdminPlatform({ ...p, heroEyebrow: eyebrow.trim() || 'events this season', heroSubtitle: subtitle.trim() });
    if (!saved) return toast.error('Could not save landing copy', 'The database did not confirm the change.');
    useData.setState({ platform: [saved] });
    toast.success('Landing copy updated', 'Visible on the landing page now.');
  };
  const toggleFeatured = async (id: string, on: boolean) => {
    if (on && (p?.featuredEventIds.length ?? featured.length) >= MAX_FEATURED) return toast.error(`Up to ${MAX_FEATURED} featured events`, 'Unfeature one first.');
    if (!p) return toast.error('Platform settings have not loaded', 'Refresh the page after the database connection is restored.');
    if (await setAdminEventFeatured(id, on) !== true) return toast.error('Could not update featured event', 'The database did not confirm the change.');
    useData.setState((state) => ({ events: state.events.map((event) => event.id === id ? { ...event, featured: on } : event) }));
    const updatedIds = on ? [...new Set([...p.featuredEventIds, id])] : p.featuredEventIds.filter((eventId) => eventId !== id);
    const saved = await saveAdminPlatform({ ...p, featuredEventIds: updatedIds });
    if (!saved) return toast.error('Featured event partially updated', 'The event was updated, but platform settings could not be synchronized.');
    useData.setState({ platform: [saved] });
  };
  const toggleCat = async (c: EventCategory, enabled: boolean) => {
    const used = live.filter((e) => e.category === c).length;
    if (!p) return toast.error('Platform settings have not loaded', 'Refresh the page after the database connection is restored.');
    const disabledCategories = enabled
      ? p.disabledCategories.filter((category) => category !== c)
      : [...new Set([...p.disabledCategories, c])];
    const saved = await saveAdminPlatform({ ...p, disabledCategories });
    if (!saved) return toast.error('Could not update category settings', 'The database did not confirm the change.');
    useData.setState({ platform: [saved] });
    toast.success(enabled ? `${c} enabled` : `${c} hidden`, !enabled && used ? `${used} live event${used > 1 ? 's' : ''} keep their category; new events can’t choose it.` : undefined);
  };

  return (
    <div className="mx-auto max-w-[1100px]">
      <PageHeader eyebrow="Communication" title="Landing content" description="What visitors see first. Changes are saved to platform settings and the public API."
        actions={<Link to="/" target="_blank" className="pill-ghost !h-10"><ExternalLink className="h-4 w-4" aria-hidden />Open landing</Link>} />
      {me && <ReadOnlyNote me={me} need="settings" />}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel aria-labelledby="hero-h">
          <PanelTitle id="hero-h" sub="The badge and paragraph beneath the headline">Hero</PanelTitle>
          <div className="space-y-4">
            <Field label="Badge text" htmlFor="c-eb" hint={`Shown as “${live.length} ${eyebrow || 'events this season'}”`}><Input id="c-eb" value={eyebrow} maxLength={40} disabled={!editable} onChange={(e) => setEyebrow(e.target.value)} /></Field>
            <Field label="Subtitle" htmlFor="c-sub" hint={`${subtitle.length}/220`}><Textarea id="c-sub" rows={4} maxLength={220} value={subtitle} disabled={!editable} onChange={(e) => setSubtitle(e.target.value)} /></Field>
            {editable && <Button variant="lime" onClick={saveHero} disabled={!dirty}>Save hero copy</Button>}
          </div>
        </Panel>
        <Panel aria-labelledby="cat-h">
          <PanelTitle id="cat-h" sub="Hidden categories disappear from public filters and the event wizard">Categories</PanelTitle>
          <ul className="grid gap-2 sm:grid-cols-2">
            {EVENT_CATEGORIES.map((c) => {
              const on = !(p?.disabledCategories ?? []).includes(c);
              return <li key={c} className="rounded-2xl border border-ink/10 bg-bg/30 px-3 py-2"><Switch id={`cat-${c}`} checked={on} onChange={(v) => editable && toggleCat(c, v)} label={c} description={`${live.filter((e) => e.category === c).length} live`} /></li>;
            })}
          </ul>
        </Panel>
        <Panel aria-labelledby="feat-h" className="lg:col-span-2">
          <PanelTitle id="feat-h" sub={`Featured events lead the landing stack and the Featured section · ${featured.length}/${MAX_FEATURED}`}>Featured events</PanelTitle>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {live.map((e) => (
              <li key={e.id}>
                <button type="button" disabled={!editable} aria-pressed={!!e.featured} onClick={() => toggleFeatured(e.id, !e.featured)}
                  className={cn('group flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition', e.featured ? 'border-champagne bg-champagne/10' : 'border-ink/10 bg-bg/30 hover:border-ink/25', !editable && 'cursor-default')}>
                  <img src={photoSrc(eventPhoto(e), true)} alt="" className="h-12 w-16 rounded-lg object-cover" loading="lazy" />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-ink">{e.title}</span><span className="text-xs text-muted">{fmtDate(e.date, 'MMM d')} · {e.category}</span></span>
                  <Star className={cn('h-5 w-5 shrink-0 transition', e.featured ? 'fill-gold dark:fill-champagne text-gold dark:text-champagne' : 'text-muted group-hover:text-ink')} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
