// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { useDeferredValue, useEffect, useState } from 'react';
import { addDays, clampToYear } from '../domain/dates';
import { newId } from '../domain/defaults';
import { capsuleState, decisionsToRevisit, inboxTask, TOOL_TABS, type ToolTab } from '../domain/tools';
import type { Capsule, Decision, DiaryEntry, ShoppingList } from '../domain/types';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { local } from '../storage/db';
import { DIARY_SEARCH } from './CommandPalette';
import { Field, Segmented } from './controls';
import { useMore } from './More';
import { Block } from './StudyBits';
import { OpenGate, Protected, useVault } from './vault';
import { AchievementsTab, TimelineTab, VisionTab, WhatIfTab } from './ToolsMore';

/** A two-step removal: the first press asks, the second removes. */
function Remove({ label, onRemove }: { label: string; onRemove: () => void }) {
  const { t } = useStore().i18n;
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="button small" aria-label={`${t('common.delete')}: ${label}`} onClick={() => setAsking(true)}>{t('common.delete')}</button>;
  return (
    <span className="actions">
      <button type="button" className="button small" onClick={() => setAsking(false)}>{t('common.cancel')}</button>
      <button type="button" className="button small danger" aria-label={`${t('tools.removeYes')}: ${label}`} onClick={onRemove}>{t('tools.removeYes')}</button>
    </span>
  );
}

function DumpTab() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const day = clampToYear(today);
  const add = () => {
    if (!text.trim()) return;
    dispatch({ type: 'tools/save', list: 'dump', item: { id: newId(), text: text.trim(), createdAt: day } });
    setText('');
    setMessage('');
  };
  const notes = [...data.tools.dump].reverse();
  return (
    <div className="stack">
      <Block title={t('tools.dump.title')}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <Field label={t('tools.dump.field')} hint={t('tools.dump.hint')}>
            {(id) => <textarea id={id} rows={3} maxLength={20000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); } }} />}
          </Field>
          <div className="actions"><button type="submit" className="button primary" disabled={!text.trim()}>{t('tools.dump.add')}</button></div>
        </form>
        {message && <p className="notice" role="status">{message}</p>}
      </Block>
      <Block title={t('tools.dump.list')} meta={String(notes.length)}>
        {notes.length === 0 ? <p className="muted">{t('tools.dump.empty')}</p> : (
          <ul className="rows">
            {notes.map((n) => (
              <li key={n.id} className="tool-row">
                <span className="grow pre">{n.text}</span>
                <span className="muted">{i18n.date(n.createdAt, { day: 'numeric', month: 'short' })}</span>
                <span className="actions">
                  <button type="button" className="button small" aria-label={`${t('tools.dump.toTask')}: ${n.text.slice(0, 40)}`} onClick={() => { dispatch({ type: 'dump/toTask', id: n.id, task: inboxTask(newId(), n.text, day) }); setMessage(t('tools.dump.moved')); }}>{t('tools.dump.toTask')}</button>
                  <Remove label={n.text.slice(0, 40)} onRemove={() => dispatch({ type: 'tools/delete', list: 'dump', id: n.id })} />
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">{t('tools.dump.note')}</p>
      </Block>
    </div>
  );
}

function DiaryTab() {
  const { data } = useStore();
  return (
    <Protected>
      <OpenGate texts={data.tools.diary.flatMap((d) => [d.title, d.text])}>
        <DiaryOpen />
      </OpenGate>
    </Protected>
  );
}

function DiaryOpen() {
  const { data, dispatch, today, i18n, toolsTarget } = useStore();
  const { t } = i18n;
  const { read, seal } = useVault();
  const day = clampToYear(today);
  const blank = (): DiaryEntry => ({ id: newId(), date: day, title: '', text: '', updatedAt: day });
  const readable = (d: DiaryEntry): DiaryEntry => ({ ...d, title: read(d.title), text: read(d.text) });
  const [draft, setDraft] = useState<DiaryEntry>(() => {
    const target = data.tools.diary.find((d) => d.id === toolsTarget);
    return target ? readable(target) : blank();
  });
  const [hide, setHide] = useState(false);
  const [search, setSearch] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    void local.get<boolean>('diary-hide').then((v) => setHide(v === true));
    void local.get<boolean>(DIARY_SEARCH).then((v) => setSearch(v === true));
  }, []);
  const entries = [...data.tools.diary].sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
  const portion = useMore(entries, 40);
  const exists = data.tools.diary.some((d) => d.id === draft.id);
  const save = async () => {
    if (!draft.text.trim() && !draft.title.trim()) return;
    dispatch({ type: 'tools/save', list: 'diary', item: { ...draft, title: await seal(draft.title.trim()), text: await seal(draft.text), updatedAt: day } });
    setMessage(t('tools.diary.saved'));
  };
  return (
    <div className="stack">
      <Block title={exists ? t('tools.diary.edit') : t('tools.diary.new')}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="form-row">
            <Field label={t('tools.date')}>{(id) => <input id={id} type="date" value={draft.date} onChange={(e) => e.target.value && setDraft({ ...draft, date: e.target.value })} />}</Field>
            <Field label={t('tools.titleOptional')}>{(id) => <input id={id} type="text" maxLength={300} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />}</Field>
          </div>
          <Field label={t('tools.diary.text')}>{(id) => <textarea id={id} rows={8} maxLength={20000} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />}</Field>
          <div className="actions">
            <button type="submit" className="button primary" disabled={!draft.text.trim() && !draft.title.trim()}>{t('common.save')}</button>
            {exists && <button type="button" className="button" onClick={() => { setDraft(blank()); setMessage(''); }}>{t('tools.diary.new')}</button>}
          </div>
          {message && <p className="notice" role="status">{message}</p>}
        </form>
        <p className="hint">{t('tools.diary.private')}</p>
      </Block>
      <Block title={t('tools.diary.list')} meta={String(entries.length)}>
        <div className="stack-tight">
          <label className="inline-check"><input type="checkbox" checked={hide} onChange={(e) => { setHide(e.target.checked); void local.set('diary-hide', e.target.checked); }} /><span>{t('tools.diary.hide')}</span></label>
          <label className="inline-check"><input type="checkbox" checked={search} onChange={(e) => { setSearch(e.target.checked); void local.set(DIARY_SEARCH, e.target.checked); }} /><span>{t('tools.diary.search')}</span></label>
        </div>
        {entries.length === 0 ? <p className="muted">{t('tools.diary.empty')}</p> : (
          <ul className="rows">
            {portion.shown.map((d) => (
              <li key={d.id} className="tool-row">
                <button type="button" className="row-open grow" onClick={() => { setDraft(readable(d)); setMessage(''); window.scrollTo({ top: 0 }); }}>
                  <strong>{i18n.date(d.date, { day: 'numeric', month: 'long' })}{read(d.title) ? ` — ${read(d.title)}` : ''}</strong>
                  {!hide && <span className="clip">{read(d.text)}</span>}
                </button>
                <Remove label={read(d.title) || i18n.date(d.date, { day: 'numeric', month: 'long' })} onRemove={() => { dispatch({ type: 'tools/delete', list: 'diary', id: d.id }); if (draft.id === d.id) setDraft(blank()); }} />
              </li>
            ))}
          </ul>
        )}
        {portion.more}
      </Block>
    </div>
  );
}

function DecisionsTab() {
  const { data, dispatch, today, i18n, toolsTarget } = useStore();
  const { t } = i18n;
  const day = clampToYear(today);
  const blank = (): Decision => ({ id: newId(), date: day, title: '', context: '', options: [], chosen: '', reasons: '', expected: '', reviewOn: null, outcome: '', lesson: '' });
  const [draft, setDraft] = useState<Decision>(() => data.tools.decisions.find((d) => d.id === toolsTarget) ?? blank());
  const [options, setOptions] = useState(draft.options.join('\n'));
  const [message, setMessage] = useState('');
  const exists = data.tools.decisions.some((d) => d.id === draft.id);
  const edit = (d: Decision) => {
    setDraft(d);
    setOptions(d.options.join('\n'));
    setMessage('');
  };
  const save = () => {
    if (!draft.title.trim()) return;
    const list = options.split('\n').map((o) => o.trim()).filter(Boolean).slice(0, 10);
    dispatch({ type: 'tools/save', list: 'decisions', item: { ...draft, title: draft.title.trim(), options: list } });
    setMessage(t('tools.saved'));
  };
  const revisit = decisionsToRevisit(data.tools.decisions, day);
  const text = (key: 'context' | 'reasons' | 'expected' | 'outcome' | 'lesson', rows = 3) => (
    <Field label={t(`tools.dec.${key}` as Key)}>{(id) => <textarea id={id} rows={rows} maxLength={20000} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />}</Field>
  );
  return (
    <div className="stack">
      {revisit.length > 0 && (
        <p className="notice" role="status">{t('tools.dec.revisit', { n: revisit.length })}</p>
      )}
      <Block title={exists ? t('tools.dec.edit') : t('tools.dec.new')}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <div className="form-row">
            <Field label={t('tools.dec.title')}>{(id) => <input id={id} type="text" maxLength={300} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />}</Field>
            <Field label={t('tools.date')}>{(id) => <input id={id} type="date" value={draft.date} onChange={(e) => e.target.value && setDraft({ ...draft, date: e.target.value })} />}</Field>
          </div>
          {text('context')}
          <Field label={t('tools.dec.options')} hint={t('tools.dec.optionsHint')}>{(id) => <textarea id={id} rows={3} value={options} onChange={(e) => setOptions(e.target.value)} />}</Field>
          <Field label={t('tools.dec.chosen')}>{(id) => <input id={id} type="text" maxLength={300} value={draft.chosen} onChange={(e) => setDraft({ ...draft, chosen: e.target.value })} />}</Field>
          {text('reasons')}
          {text('expected')}
          <Field label={t('tools.dec.reviewOn')} hint={t('tools.dec.reviewHint')}>{(id) => <input id={id} type="date" value={draft.reviewOn ?? ''} onChange={(e) => setDraft({ ...draft, reviewOn: e.target.value || null })} />}</Field>
          {exists && text('outcome')}
          {exists && text('lesson')}
          <div className="actions">
            <button type="submit" className="button primary" disabled={!draft.title.trim()}>{t('common.save')}</button>
            {exists && <button type="button" className="button" onClick={() => edit(blank())}>{t('tools.dec.new')}</button>}
          </div>
          {message && <p className="notice" role="status">{message}</p>}
        </form>
      </Block>
      <Block title={t('tools.dec.list')} meta={String(data.tools.decisions.length)}>
        {data.tools.decisions.length === 0 ? <p className="muted">{t('tools.dec.empty')}</p> : (
          <ul className="rows">
            {[...data.tools.decisions].sort((a, b) => b.date.localeCompare(a.date)).map((d) => (
              <li key={d.id} className="tool-row">
                <button type="button" className="row-open grow" onClick={() => edit(d)}>
                  <strong>{d.title}</strong>
                  <span className="clip">{[i18n.date(d.date, { day: 'numeric', month: 'long' }), d.chosen && t('tools.dec.chosenShort', { text: d.chosen }), revisit.includes(d) && t('tools.dec.lookAgain')].filter(Boolean).join(' · ')}</span>
                </button>
                <Remove label={d.title} onRemove={() => { dispatch({ type: 'tools/delete', list: 'decisions', id: d.id }); if (draft.id === d.id) edit(blank()); }} />
              </li>
            ))}
          </ul>
        )}
      </Block>
    </div>
  );
}

function CapsulesTab() {
  const { data } = useStore();
  return (
    <Protected>
      <OpenGate texts={data.tools.capsules.filter((c) => c.openedAt).map((c) => c.text)}>
        <CapsulesOpen />
      </OpenGate>
    </Protected>
  );
}

function CapsulesOpen() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const { read, seal } = useVault();
  const day = clampToYear(today);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [openOn, setOpenOn] = useState(addDays(day, 30));
  const [early, setEarly] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const valid = text.trim() !== '' && openOn > day && openOn <= '2037-12-31';
  const sealLetter = async () => {
    if (!valid) return;
    const item: Capsule = { id: newId(), writtenAt: day, openOn, title: title.trim(), text: await seal(text), openedAt: null };
    dispatch({ type: 'tools/save', list: 'capsules', item });
    setTitle('');
    setText('');
    setMessage(t('tools.cap.sealed', { date: i18n.date(openOn, { day: 'numeric', month: 'long', year: 'numeric' }) }));
  };
  const open = (c: Capsule) => dispatch({ type: 'tools/save', list: 'capsules', item: { ...c, openedAt: day } });
  const letters = [...data.tools.capsules].sort((a, b) => a.openOn.localeCompare(b.openOn));
  return (
    <div className="stack">
      <Block title={t('tools.cap.new')}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void sealLetter(); }}>
          <div className="form-row">
            <Field label={t('tools.titleOptional')}>{(id) => <input id={id} type="text" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
            <Field label={t('tools.cap.openOn')}>{(id) => <input id={id} type="date" min={addDays(day, 1)} max="2037-12-31" value={openOn} onChange={(e) => setOpenOn(e.target.value)} />}</Field>
          </div>
          <Field label={t('tools.cap.text')}>{(id) => <textarea id={id} rows={6} maxLength={20000} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
          <div className="actions"><button type="submit" className="button primary" disabled={!valid}>{t('tools.cap.seal')}</button></div>
          {message && <p className="notice" role="status">{message}</p>}
        </form>
        <p className="hint">{t('tools.cap.honest')}</p>
      </Block>
      <Block title={t('tools.cap.list')} meta={String(letters.length)}>
        {letters.length === 0 ? <p className="muted">{t('tools.cap.empty')}</p> : (
          <ul className="rows">
            {letters.map((c) => {
              const state = capsuleState(c, day);
              const name = c.title || t('tools.cap.untitled', { date: i18n.date(c.writtenAt, { day: 'numeric', month: 'long' }) });
              return (
                <li key={c.id} className="capsule">
                  <div className="tool-row">
                    <strong className="grow">{name}</strong>
                    <span className="muted">{state === 'sealed' ? t('tools.cap.until', { date: i18n.date(c.openOn, { day: 'numeric', month: 'long', year: 'numeric' }) }) : t('tools.cap.written', { date: i18n.date(c.writtenAt, { day: 'numeric', month: 'long' }) })}</span>
                  </div>
                  {state === 'opened' && <p className="pre">{read(c.text)}</p>}
                  <div className="actions">
                    {state === 'ready' && <button type="button" className="button small primary" onClick={() => open(c)}>{t('tools.cap.open')}</button>}
                    {state === 'sealed' && early !== c.id && <button type="button" className="button small" onClick={() => setEarly(c.id)}>{t('tools.cap.early')}</button>}
                    {state === 'sealed' && early === c.id && (
                      <span className="confirm" role="alert">
                        <span>{t('tools.cap.earlyAsk')}</span>
                        <button type="button" className="button small" onClick={() => setEarly(null)}>{t('common.cancel')}</button>
                        <button type="button" className="button small" onClick={() => { open(c); setEarly(null); }}>{t('tools.cap.earlyYes')}</button>
                      </span>
                    )}
                    <Remove label={name} onRemove={() => dispatch({ type: 'tools/delete', list: 'capsules', id: c.id })} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Block>
    </div>
  );
}

function ShoppingTab() {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const [title, setTitle] = useState('');
  const [items, setItems] = useState<Record<string, { text: string; amount: string }>>({});
  const save = (list: ShoppingList) => dispatch({ type: 'tools/save', list: 'shopping', item: list });
  const addList = () => {
    if (!title.trim()) return;
    save({ id: newId(), title: title.trim(), items: [] });
    setTitle('');
  };
  return (
    <div className="stack">
      <Block title={t('tools.shop.new')}>
        <form className="form-row" onSubmit={(e) => { e.preventDefault(); addList(); }}>
          <Field label={t('tools.shop.listName')}>{(id) => <input id={id} type="text" maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
          <div className="actions align-end"><button type="submit" className="button primary" disabled={!title.trim()}>{t('tools.shop.addList')}</button></div>
        </form>
      </Block>
      {data.tools.shopping.length === 0 && <p className="muted">{t('tools.shop.empty')}</p>}
      {data.tools.shopping.map((list) => {
        const draft = items[list.id] ?? { text: '', amount: '' };
        const add = () => {
          if (!draft.text.trim() || list.items.length >= 300) return;
          save({ ...list, items: [...list.items, { id: newId(), text: draft.text.trim(), amount: draft.amount.trim(), done: false }] });
          setItems({ ...items, [list.id]: { text: '', amount: '' } });
        };
        const left = list.items.filter((i) => !i.done).length;
        return (
          <Block key={list.id} title={list.title} meta={t('tools.shop.left', { n: left, total: list.items.length })}>
            <ul className="rows">
              {list.items.map((item) => (
                <li key={item.id} className="tool-row">
                  <label className="inline-check grow">
                    <input type="checkbox" checked={item.done} onChange={(e) => save({ ...list, items: list.items.map((x) => (x.id === item.id ? { ...x, done: e.target.checked } : x)) })} />
                    <span className={item.done ? 'struck' : undefined}>{item.text}{item.amount ? ` — ${item.amount}` : ''}</span>
                  </label>
                  <button type="button" className="button small" aria-label={`${t('common.delete')}: ${item.text}`} onClick={() => save({ ...list, items: list.items.filter((x) => x.id !== item.id) })}>{t('common.delete')}</button>
                </li>
              ))}
            </ul>
            <form className="form-row" onSubmit={(e) => { e.preventDefault(); add(); }}>
              <Field label={t('tools.shop.item')}>{(id) => <input id={id} type="text" maxLength={300} value={draft.text} onChange={(e) => setItems({ ...items, [list.id]: { ...draft, text: e.target.value } })} />}</Field>
              <Field label={t('tools.shop.amount')}>{(id) => <input id={id} type="text" maxLength={40} value={draft.amount} onChange={(e) => setItems({ ...items, [list.id]: { ...draft, amount: e.target.value } })} />}</Field>
              <div className="actions align-end"><button type="submit" className="button" disabled={!draft.text.trim()} aria-label={`${t('tools.shop.addItem')}: ${list.title}`}>{t('tools.shop.addItem')}</button></div>
            </form>
            <div className="actions">
              {list.items.some((i) => i.done) && <button type="button" className="button small" onClick={() => save({ ...list, items: list.items.filter((i) => !i.done) })}>{t('tools.shop.clearDone')}</button>}
              <Remove label={list.title} onRemove={() => dispatch({ type: 'tools/delete', list: 'shopping', id: list.id })} />
            </div>
          </Block>
        );
      })}
    </div>
  );
}

/** Stage 9: the person's own tools. Everything here is optional, written by the person and never scored. */
export function ToolsView() {
  const { data, i18n, toolsTab: chosen, setToolsTab } = useStore();
  const { t } = i18n;
  const tabs = TOOL_TABS.filter((x) => !data.settings.hiddenSections.includes(`tools.${x}`));
  const tab = tabs.includes(chosen) ? chosen : tabs[0];
  const content = useDeferredValue(tab);
  return (
    <section className="view wide study-view">
      <header className="view-head">
        <h1>{t('nav.tools')}</h1>
      </header>
      <div className="cal-bar">
        {tab && <Segmented label={t('tools.tab')} value={tab} onChange={(next: ToolTab) => setToolsTab(next)} options={tabs.map((x) => ({ value: x, label: t(`tools.tab.${x}` as Key) }))} />}
      </div>
      {!tab && <p className="muted">{t('sec.allHidden')}</p>}
      {content === 'dump' && <DumpTab />}
      {content === 'diary' && <DiaryTab />}
      {content === 'decisions' && <DecisionsTab />}
      {content === 'timeline' && <TimelineTab />}
      {content === 'achievements' && <AchievementsTab />}
      {content === 'capsules' && <CapsulesTab />}
      {content === 'vision' && <VisionTab />}
      {content === 'whatif' && <WhatIfTab />}
      {content === 'shopping' && <ShoppingTab />}
    </section>
  );
}
