import { useEffect, useState } from 'react';
import { addDays, clampToYear, isInYear, YEAR_END } from '../domain/dates';
import { DAILY_LIMIT_MAX, DAILY_LIMIT_MIN, newId } from '../domain/defaults';
import { goalLines } from '../domain/analytics';
import { achievements, recoveryDays, timeline, TOOL_AREAS, VISION_IMAGE_MAX, visionImageId, type AchievementSource } from '../domain/tools';
import { simulate, type Scenario, type WhatIf } from '../domain/whatif';
import type { ToolArea, VisionCard } from '../domain/types';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { files } from '../storage/db';
import { Field, ProgressBar } from './controls';
import { Block } from './StudyBits';

const areaLabel = (area: ToolArea): Key => (area === 'family' ? 'tools.area.family' : (`category.${area}` as Key));

function AreaSelect({ value, onChange, all }: { value: ToolArea | ''; onChange: (area: ToolArea | '') => void; all?: boolean }) {
  const { t } = useStore().i18n;
  return (
    <Field label={t(all ? 'tools.areaFilter' : 'tools.area')}>
      {(id) => (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value as ToolArea | '')}>
          {all && <option value="">{t('tools.areaAll')}</option>}
          {TOOL_AREAS.map((a) => <option key={a} value={a}>{t(areaLabel(a))}</option>)}
        </select>
      )}
    </Field>
  );
}

/** A form for a dated entry of one's own: an event of the timeline or an achievement. */
function EntryForm({ list, submit }: { list: 'timeline' | 'achievements'; submit: string }) {
  const { dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [date, setDate] = useState(clampToYear(today));
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [area, setArea] = useState<ToolArea>('personal');
  const [message, setMessage] = useState('');
  const save = () => {
    if (!title.trim()) return;
    dispatch({ type: 'tools/save', list, item: { id: newId(), date, title: title.trim(), note: note.trim(), area } });
    setTitle('');
    setNote('');
    setMessage(t('tools.saved'));
  };
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="form-row">
        <Field label={t('tools.whatHappened')}>{(id) => <input id={id} type="text" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label={t('tools.date')}>{(id) => <input id={id} type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />}</Field>
        <AreaSelect value={area} onChange={(a) => a && setArea(a)} />
      </div>
      <Field label={t('tools.noteOptional')}>{(id) => <textarea id={id} rows={2} maxLength={20000} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <div className="actions"><button type="submit" className="button primary" disabled={!title.trim()}>{submit}</button></div>
      {message && <p className="notice" role="status">{message}</p>}
    </form>
  );
}

const sourceLabel = (source: AchievementSource | 'event'): Key => `tools.src.${source}` as Key;

export function TimelineTab() {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const [area, setArea] = useState<ToolArea | ''>('');
  const items = timeline(data).filter((i) => !area || i.area === area);
  const months = new Map<string, typeof items>();
  for (const item of items) {
    const key = item.date.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), item]);
  }
  return (
    <div className="stack">
      <Block title={t('tools.tl.new')}><EntryForm list="timeline" submit={t('tools.tl.add')} /></Block>
      <Block title={t('tools.tl.title')} meta={String(items.length)}>
        <AreaSelect value={area} onChange={setArea} all />
        {items.length === 0 ? <p className="muted">{t('tools.tl.empty')}</p> : (
          <ol className="timeline">
            {[...months.entries()].map(([month, list]) => (
              <li key={month}>
                <h3>{i18n.date(`${month}-01`, { month: 'long', year: 'numeric' })}</h3>
                <ul className="rows">
                  {list.map((item) => (
                    <li key={item.key} className="tool-row">
                      <span className="muted tl-date">{i18n.date(item.date, { day: 'numeric', month: 'short' })}</span>
                      <span className="grow"><strong>{item.title}</strong>{item.note && <span className="clip">{item.note}</span>}</span>
                      <span className="chip">{t(sourceLabel(item.source))}</span>
                      {item.source === 'event' && <button type="button" className="button small" aria-label={`${t('common.delete')}: ${item.title}`} onClick={() => dispatch({ type: 'tools/delete', list: 'timeline', id: item.id })}>{t('common.delete')}</button>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
        <p className="hint">{t('tools.tl.hint')}</p>
      </Block>
    </div>
  );
}

export function AchievementsTab() {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const [area, setArea] = useState<ToolArea | ''>('');
  const items = achievements(data).filter((a) => !area || a.area === area);
  return (
    <div className="stack">
      <Block title={t('tools.ach.new')}><EntryForm list="achievements" submit={t('tools.ach.add')} /></Block>
      <Block title={t('tools.ach.title')} meta={String(items.length)}>
        <AreaSelect value={area} onChange={setArea} all />
        {items.length === 0 ? <p className="muted">{t('tools.ach.empty')}</p> : (
          <ul className="rows">
            {items.map((a) => (
              <li key={a.key} className="tool-row">
                <span className="muted tl-date">{a.date ? i18n.date(a.date, { day: 'numeric', month: 'short' }) : t('tools.ach.noDate')}</span>
                <span className="grow"><strong>{a.title}</strong>{a.detail && <span className="clip">{a.detail}</span>}</span>
                <span className="chip">{t(sourceLabel(a.source))}</span>
                {a.source === 'manual' && <button type="button" className="button small" aria-label={`${t('common.delete')}: ${a.title}`} onClick={() => dispatch({ type: 'tools/delete', list: 'achievements', id: a.id })}>{t('common.delete')}</button>}
              </li>
            ))}
          </ul>
        )}
        <p className="hint">{t('tools.ach.hint')}</p>
      </Block>
    </div>
  );
}

/** A picture of a vision card, read from the device's file store. */
function VisionImage({ card }: { card: VisionCard }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let made: string | null = null;
    let live = true;
    void files.get(visionImageId(card.id)).then((blob) => {
      if (!blob || !live) return;
      made = URL.createObjectURL(blob);
      setUrl(made);
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [card.id]);
  return url ? <img src={url} alt="" className="vision-img" /> : null;
}

export function VisionTab() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [area, setArea] = useState<ToolArea>('personal');
  const [goalId, setGoalId] = useState('');
  const [picture, setPicture] = useState<File | null>(null);
  const [error, setError] = useState('');
  const lines = new Map(goalLines(data, today).map((l) => [l.goal.id, l]));
  const goals = data.goals.filter((g) => g.state === 'active' || g.state === 'paused');
  const add = async () => {
    const goal = data.goals.find((g) => g.id === goalId);
    if (!title.trim() && !goal) return;
    if (picture && (picture.size > VISION_IMAGE_MAX || !/^image\/(png|jpeg|webp|gif)$/.test(picture.type))) return setError(t('tools.vis.badImage'));
    const id = newId();
    const image = picture ? await files.put(visionImageId(id), picture) : false;
    if (picture && !image) return setError(t('notice.saveFailed'));
    dispatch({ type: 'tools/save', list: 'vision', item: { id, goalId: goal ? goal.id : null, title: title.trim(), note: note.trim(), area: goal ? goal.category : area, image } });
    setTitle('');
    setNote('');
    setGoalId('');
    setPicture(null);
    setError('');
  };
  const remove = (card: VisionCard) => {
    if (card.image) void files.remove(visionImageId(card.id));
    dispatch({ type: 'tools/delete', list: 'vision', id: card.id });
  };
  const cards = data.tools.vision;
  const areas = TOOL_AREAS.filter((a) => cards.some((c) => c.area === a));
  return (
    <div className="stack">
      <Block title={t('tools.vis.new')}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <div className="form-row">
            <Field label={t('tools.vis.goal')}>
              {(id) => (
                <select id={id} value={goalId} onChange={(e) => setGoalId(e.target.value)}>
                  <option value="">{t('tools.vis.noGoal')}</option>
                  {goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
                </select>
              )}
            </Field>
            <Field label={t('tools.vis.cardTitle')}>{(id) => <input id={id} type="text" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
            {!goalId && <AreaSelect value={area} onChange={(a) => a && setArea(a)} />}
          </div>
          <Field label={t('tools.vis.why')}>{(id) => <textarea id={id} rows={2} maxLength={20000} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          <Field label={t('tools.vis.picture')} hint={t('tools.vis.pictureHint')}>{(id) => <input id={id} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => setPicture(e.target.files?.[0] ?? null)} />}</Field>
          <div className="actions"><button type="submit" className="button primary" disabled={!title.trim() && !goalId}>{t('tools.vis.add')}</button></div>
          {error && <p className="notice error" role="alert">{error}</p>}
        </form>
      </Block>
      {cards.length === 0 && <p className="muted">{t('tools.vis.empty')}</p>}
      {areas.map((a) => (
        <section key={a} className="vision-area" aria-label={t(areaLabel(a))}>
          <h2>{t(areaLabel(a))}</h2>
          <ul className="vision-grid">
            {cards.filter((c) => c.area === a).map((card) => {
              const goal = data.goals.find((g) => g.id === card.goalId);
              const line = goal ? lines.get(goal.id) : undefined;
              const name = card.title || goal?.title || '';
              return (
                <li key={card.id} className="vision-card" style={goal ? { ['--gh' as string]: goal.hue } : undefined}>
                  {card.image && <VisionImage card={card} />}
                  <strong>{name}</strong>
                  {goal && card.title && <span className="muted">{goal.title}</span>}
                  {(card.note || goal?.note) && <p className="pre">{card.note || goal?.note}</p>}
                  {line?.stages != null && <ProgressBar percent={line.stages} label={t('an.goalStages', { title: goal!.title })} />}
                  <button type="button" className="button small" aria-label={`${t('common.delete')}: ${name}`} onClick={() => remove(card)}>{t('common.delete')}</button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="hint">{t('tools.vis.hint')}</p>
    </div>
  );
}

type Kind = 'recovery' | 'low' | 'event' | 'limit';

export function WhatIfTab() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const day = clampToYear(today);
  const [kind, setKind] = useState<Kind>('recovery');
  const [days, setDays] = useState(3);
  const [date, setDate] = useState(day);
  const [start, setStart] = useState('16:00');
  const [end, setEnd] = useState('18:00');
  const [title, setTitle] = useState('');
  const [limit, setLimit] = useState(String(Math.max(DAILY_LIMIT_MIN, data.settings.dailyLimitMinutes - 60)));
  const [result, setResult] = useState<WhatIf | null>(null);
  const [message, setMessage] = useState('');
  const scenario = (): Scenario | null => {
    if (kind === 'recovery' || kind === 'low') {
      const span = recoveryDays(day, days);
      return { kind: 'mode', mode: kind, from: span.from, to: [span.to, YEAR_END].sort()[0] as string };
    }
    if (kind === 'event') {
      if (!isInYear(date) || !title.trim() || end <= start) return null;
      const at = new Date().toISOString();
      return { kind: 'event', event: { id: newId(), title: title.trim(), category: 'personal', start, end, date, repeat: null, remindMinutes: null, createdAt: at, updatedAt: at } };
    }
    const minutes = Number(limit);
    return Number.isFinite(minutes) && minutes >= DAILY_LIMIT_MIN && minutes <= DAILY_LIMIT_MAX ? { kind: 'limit', minutes } : null;
  };
  const run = () => {
    const s = scenario();
    setMessage('');
    setResult(s ? simulate(data, s, day) : null);
  };
  const apply = () => {
    if (!result) return;
    if (result.limit !== null) dispatch({ type: 'settings/update', patch: { dailyLimitMinutes: result.limit } });
    dispatch({ type: 'plan/apply', request: result.request, proposal: result.proposal });
    setResult(null);
    setMessage(t('tools.wi.applied'));
  };
  const short = (d: string) => i18n.date(d, { day: 'numeric', month: 'short' });
  return (
    <div className="stack">
      <Block title={t('tools.wi.title')}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(); }}>
          <Field label={t('tools.wi.kind')}>
            {(id) => (
              <select id={id} value={kind} onChange={(e) => { setKind(e.target.value as Kind); setResult(null); }}>
                {(['recovery', 'low', 'event', 'limit'] as const).map((k) => <option key={k} value={k}>{t(`tools.wi.kind.${k}` as Key)}</option>)}
              </select>
            )}
          </Field>
          {(kind === 'recovery' || kind === 'low') && (
            <Field label={t('tools.wi.days')}>
              {(id) => (
                <select id={id} value={days} onChange={(e) => setDays(Number(e.target.value))}>
                  {[1, 3, 7, 14].map((n) => <option key={n} value={n}>{t('tools.wi.daysN', { n, from: short(day), to: short(addDays(day, n - 1)) })}</option>)}
                </select>
              )}
            </Field>
          )}
          {kind === 'event' && (
            <div className="form-row">
              <Field label={t('tools.wi.eventTitle')}>{(id) => <input id={id} type="text" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
              <Field label={t('tools.date')}>{(id) => <input id={id} type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />}</Field>
              <Field label={t('tools.wi.start')}>{(id) => <input id={id} type="time" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
              <Field label={t('tools.wi.end')}>{(id) => <input id={id} type="time" value={end} onChange={(e) => setEnd(e.target.value)} />}</Field>
            </div>
          )}
          {kind === 'limit' && (
            <Field label={t('tools.wi.limit')} hint={t('tools.wi.limitNow', { now: i18n.duration(data.settings.dailyLimitMinutes) })}>
              {(id) => <input id={id} type="number" min={DAILY_LIMIT_MIN} max={DAILY_LIMIT_MAX} step={15} value={limit} onChange={(e) => setLimit(e.target.value)} />}
            </Field>
          )}
          <div className="actions"><button type="submit" className="button primary">{t('tools.wi.try')}</button></div>
          {message && <p className="notice" role="status">{message}</p>}
        </form>
        <p className="hint">{t('tools.wi.hint')}</p>
      </Block>
      {result && (
        <Block title={t('tools.wi.result')}>
          {result.moved + result.dropped === 0 ? <p>{t('tools.wi.nothing')}</p> : (
            <ul className="facts">
              <li><span className="muted">{t('tools.wi.moved')}</span><span>{result.moved}</span></li>
              <li><span className="muted">{t('tools.wi.dropped')}</span><span>{result.dropped}</span></li>
              <li><span className="muted">{t('tools.wi.daysTouched')}</span><span>{result.days.length}</span></li>
            </ul>
          )}
          {result.goals.length > 0 && (
            <ul className="rows">
              {result.goals.map((g) => <li key={g.goalId ?? g.title} className="tool-row"><span className="grow">{g.title}</span><span className="muted">{t('tools.wi.goalEffect', { moved: g.moved, dropped: g.dropped })}</span></li>)}
            </ul>
          )}
          {result.dropped > 0 && <p className="hint">{t('tools.wi.droppedHint')}</p>}
          {result.overloaded.length > 0 && <p className="notice">{t('tools.wi.overloaded', { n: result.overloaded.length, first: short(result.overloaded[0]!) })}</p>}
          <div className="actions">
            <button type="button" className="button" onClick={() => setResult(null)}>{t('tools.wi.forget')}</button>
            <button type="button" className="button primary" onClick={apply}>{t('tools.wi.apply')}</button>
          </div>
          <p className="hint">{t('tools.wi.applyHint')}</p>
        </Block>
      )}
    </div>
  );
}
