// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AI_LIMITS, AI_MODES, AI_PARTS, buildContext, chatTitle, checkActions, fitHistory, MODE_PARTS, readActions, SENSITIVE_PARTS, splitAnswer, splitThinking, systemPrompt, type Checked } from '../domain/ai';
import { newId, TASK_EXTRAS } from '../domain/defaults';
import { fold } from '../domain/kb';
import type { AiChat, AiMessage, AiMode, AiPart, AiProvider } from '../domain/types';
import type { Key } from '../i18n';
import { AiError, apiBase, chat, isLocal, type AiErrorKind } from '../integrations/ai';
import { loadKeys } from '../integrations/aiStore';
import { useStore } from '../state/store';
import { Field } from './controls';
import { Icon } from './Icon';

export const aiErrorKey = (kind: AiErrorKind): Key => `ai.err.${kind}` as Key;
const local = (provider: AiProvider) => {
  try {
    return isLocal(apiBase(provider.kind, provider.baseUrl));
  } catch {
    return isLocal(provider.baseUrl);
  }
};

/** Suggestions of one answer: each is shown with its reason and applied only when the person ticks it and confirms. */
function Suggestions({ chatId, message }: { chatId: string; message: AiMessage }) {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const answer = splitThinking(message.text).answer;
  const actions = useMemo(() => readActions(splitAnswer(answer).raw), [answer]);
  const checked = useMemo(() => checkActions(data, actions, message.refs ?? { tasks: {}, goals: {} }, today), [data, actions, message.refs, today]);
  const [picked, setPicked] = useState<number[]>([]);
  const [said, setSaid] = useState('');
  if (actions.length === 0) return null;
  const applied = message.applied ?? [];
  const date = (iso: string) => i18n.date(iso, { day: 'numeric', month: 'long', weekday: 'short' });
  const describe = (c: Checked): string => {
    const a = c.action;
    if (a.do === 'add_task') return t('ai.act.addTask', { title: a.title, date: date(a.date), minutes: a.minutes });
    if (a.do === 'move_task') {
      const task = data.tasks.find((x) => x.id === c.taskId);
      return t('ai.act.moveTask', { title: task?.title ?? a.task, from: task ? date(task.date) : '—', date: date(a.date) });
    }
    if (a.do === 'add_milestone') return t('ai.act.addMilestone', { title: a.title, goal: data.goals.find((g) => g.id === c.goalId)?.title ?? a.goal, due: a.due ? date(a.due) : t('ai.act.noDue') });
    if (a.do === 'add_card') return t('ai.act.addCard', { front: a.front, back: a.back });
    return t('ai.act.addNote', { title: a.title });
  };
  const apply = () => {
    // The plan is checked again at this very moment: what was free when the answer came may be taken by now.
    const now = checkActions(data, actions, message.refs ?? { tasks: {}, goals: {} }, today);
    const done: number[] = [];
    for (const i of [...picked].sort((a, b) => a - b)) {
      const c = now[i];
      if (!c || c.refusal || applied.includes(i)) continue;
      const a = c.action;
      if (a.do === 'add_task') dispatch({ type: 'task/add', task: { ...TASK_EXTRAS, id: newId(), goalId: null, projectId: null, title: a.title, date: a.date, minutes: a.minutes, slot: 'day', time: null, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null } });
      else if (a.do === 'move_task' && c.taskId) dispatch({ type: 'task/update', id: c.taskId, patch: { date: a.date } });
      else if (a.do === 'add_milestone' && c.goalId) dispatch({ type: 'goal/milestone', goalId: c.goalId, milestone: { id: newId(), title: a.title, due: a.due, weight: 1, done: false, doneAt: null, steps: [] } });
      else if (a.do === 'add_card') dispatch({ type: 'kb/save', list: 'cards', item: { id: newId(), front: a.front, back: a.back, deck: a.deck, noteId: null, materialId: null, createdAt: today, due: today, interval: 0, reviews: 0, lastAt: null, paused: false } });
      else if (a.do === 'add_note') {
        // Notes are found by title, so a title that is taken gets a number.
        let title = a.title;
        for (let n = 2; data.kb.notes.some((x) => fold(x.title) === fold(title)); n++) title = `${a.title} (${n})`;
        dispatch({ type: 'kb/save', list: 'notes', item: { id: newId(), kind: 'note', title, body: a.body, category: '', tags: [], materialId: null, pinned: false, createdAt: today, updatedAt: today } });
      }
      done.push(i);
    }
    dispatch({ type: 'ai/message', chatId, message: { ...message, applied: [...applied, ...done] } });
    setPicked([]);
    setSaid(t('ai.act.applied', { n: done.length }));
  };
  return (
    <div className="ai-actions">
      <p className="ai-actions-title">{t('ai.act.title')}</p>
      <ul>
        {checked.map((c, i) => {
          const isApplied = applied.includes(i);
          const blocked = c.refusal !== null;
          return (
            <li key={i}>
              <label className="inline-check">
                <input type="checkbox" checked={picked.includes(i)} disabled={isApplied || blocked} onChange={(e) => setPicked(e.target.checked ? [...picked, i] : picked.filter((x) => x !== i))} />
                <span>{describe(c)}</span>
              </label>
              {c.action.why && <p className="hint">{t('ai.act.why', { why: c.action.why })}</p>}
              {isApplied && <p className="hint">{t('ai.act.done')}</p>}
              {!isApplied && blocked && <p className="hint ai-refused">{t(`ai.refuse.${c.refusal}` as Key)}</p>}
              {!isApplied && !blocked && c.roomAfter !== undefined && <p className="hint">{t('ai.act.room', { time: i18n.duration(Math.max(0, c.roomAfter)) })}</p>}
            </li>
          );
        })}
      </ul>
      <div className="actions">
        <button type="button" className="button primary small" disabled={picked.length === 0} onClick={apply}>{t('ai.act.apply', { n: picked.length })}</button>
        {said && <span className="muted" role="status">{said}</span>}
      </div>
      <p className="hint">{t('ai.act.hint')}</p>
    </div>
  );
}

export default function AiPanel() {
  const { data, dispatch, today, i18n, go, aiDraft, askAi, setAiOpen } = useStore();
  const { t } = i18n;
  const { ai } = data;
  const provider = ai.providers.find((p) => p.id === ai.activeId) ?? null;
  const [chatId, setChatId] = useState<string | null>(null);
  const [mode, setMode] = useState<AiMode>(ai.mode);
  const [parts, setParts] = useState<AiPart[]>(ai.parts);
  const [input, setInput] = useState('');
  const [doc, setDoc] = useState<{ title: string; text: string } | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [showSent, setShowSent] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [notice, setNotice] = useState('');
  const stop = useRef<AbortController | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const current = ai.chats.find((c) => c.id === chatId) ?? null;
  const outside = provider ? !local(provider) : false;
  // Private records never go to an outside service unless the person agreed to exactly that in the settings.
  const allowed = (part: AiPart) => !(outside && SENSITIVE_PARTS.includes(part) && !ai.sensitiveConsent);
  const shared = parts.filter(allowed);
  const context = useMemo(() => buildContext(data, shared, today), [data, shared, today]);

  // A request from another screen ("ask about this page") fills the form; nothing is sent until the person presses the button.
  useEffect(() => {
    if (!aiDraft) return;
    if (aiDraft.mode) {
      setMode(aiDraft.mode);
      setParts([...MODE_PARTS[aiDraft.mode]]);
    }
    if (aiDraft.prompt !== undefined) setInput(aiDraft.prompt);
    setDoc(aiDraft.document ?? null);
    setChatId(null);
    askAi(null);
    box.current?.focus();
  }, [aiDraft, askAi]);
  useEffect(() => {
    box.current?.focus();
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the view follows the answer as it grows and every new message
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [pending, current?.messages.length]);
  useEffect(() => () => stop.current?.abort(), []);
  // Escape closes the panel wherever the focus is, unless a dialog is open on top of it.
  // The listener is there from the very first frame of the panel.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('.modal-backdrop')) setAiOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setAiOpen]);

  const changeMode = (next: AiMode) => {
    setMode(next);
    setParts([...MODE_PARTS[next]]);
    dispatch({ type: 'ai/settings', patch: { mode: next } });
  };
  const send = async (event: FormEvent) => {
    event.preventDefault();
    const question = input.trim();
    if (!question || pending !== null) return;
    setNotice('');
    if (!provider) return setNotice(t('ai.noProvider'));
    if (outside && !provider.consent) return setNotice(t('ai.needConsent'));
    const id = chatId ?? newId();
    const before = current?.messages ?? [];
    const user: AiMessage = { id: newId(), role: 'user', text: question.slice(0, AI_LIMITS.message), at: new Date().toISOString(), shared, ...(doc ? { document: doc.title } : {}) };
    const base: AiChat = current ?? { id, title: chatTitle(question), mode, providerId: provider.id, createdAt: today, updatedAt: today, messages: [] };
    dispatch({ type: 'ai/chat', chat: { ...base, mode, providerId: provider.id, updatedAt: today, messages: [...before, user] } });
    setChatId(id);
    setInput('');
    setPending('');
    const control = new AbortController();
    stop.current = control;
    const turns = [
      { role: 'system' as const, content: systemPrompt(mode, context.text, doc?.text ?? '') },
      ...fitHistory(before.filter((m) => !m.error)).map((m) => ({ role: m.role, content: m.role === 'assistant' ? splitThinking(m.text).answer : m.text })),
      { role: 'user' as const, content: user.text },
    ];
    let reply: AiMessage;
    try {
      const keys = await loadKeys();
      const result = await chat({ enabled: ai.enabled, provider, key: keys[provider.id] ?? '' }, turns, { signal: control.signal, onText: (piece) => setPending((text) => (text ?? '') + piece) });
      reply = { id: newId(), role: 'assistant', text: result.text.slice(0, AI_LIMITS.message), at: new Date().toISOString(), stats: result.stats, refs: { tasks: context.tasks, goals: context.goals } };
    } catch (error) {
      const failure = error instanceof AiError ? error : new AiError('network');
      const partial = failure.kind === 'stopped' || failure.kind === 'network' || failure.kind === 'timeout' ? failure.detail : '';
      reply = { id: newId(), role: 'assistant', text: partial.slice(0, AI_LIMITS.message), at: new Date().toISOString(), error: failure.kind, ...(partial ? { refs: { tasks: context.tasks, goals: context.goals } } : {}), ...(failure.kind !== 'stopped' && failure.kind !== 'network' && failure.kind !== 'timeout' && failure.detail ? { detail: failure.detail } : {}) };
    }
    stop.current = null;
    setPending(null);
    dispatch({ type: 'ai/message', chatId: id, message: reply });
  };
  const quick = (key: Key) => {
    setInput(t(key));
    box.current?.focus();
  };
  const settings = () => {
    setAiOpen(false);
    go('settings');
  };
  const live = pending !== null ? splitThinking(pending) : null;

  return (
    <aside className="ai-panel" role="dialog" aria-modal="false" aria-label={t('ai.title')}>
      <header className="ai-head">
        <h2>{t('ai.title')}</h2>
        <button type="button" className="icon-button" aria-label={t('ai.close')} onClick={() => setAiOpen(false)}><Icon name="close" size={18} /></button>
        <div className="actions">
          <button type="button" className="button small" onClick={() => { setChatId(null); setDoc(null); setShowHistory(false); box.current?.focus(); }}>{t('ai.new')}</button>
          <button type="button" className="button small" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>{t('ai.history')}</button>
        </div>
      </header>

      {showHistory ? (
        <div className="ai-body">
          {ai.chats.length === 0 ? <p className="muted">{t('ai.noHistory')}</p> : (
            <ul className="rows">
              {[...ai.chats].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((c) => (
                <li key={c.id} className="row-line">
                  <button type="button" className="row-open" onClick={() => { setChatId(c.id); setMode(c.mode); setShowHistory(false); }}>
                    <strong>{c.title}</strong>
                    <span className="muted">{t(`ai.mode.${c.mode}` as Key)} · {i18n.date(c.updatedAt, { day: 'numeric', month: 'long' })} · {t('ai.nMessages', { n: c.messages.length })}</span>
                  </button>
                  <button type="button" className="button small" aria-label={t('ai.deleteChat', { title: c.title })} onClick={() => { if (chatId === c.id) setChatId(null); dispatch({ type: 'ai/chatDelete', id: c.id }); }}>{t('common.delete')}</button>
                </li>
              ))}
            </ul>
          )}
          <p className="hint">{t('ai.historyHint')}</p>
        </div>
      ) : (
        <>
          <div className="ai-body">
            <div className="plan-form">
              <Field label={t('ai.modeLabel')}>{(id) => <select id={id} value={mode} onChange={(e) => changeMode(e.target.value as AiMode)}>{AI_MODES.map((m) => <option key={m} value={m}>{t(`ai.mode.${m}` as Key)}</option>)}</select>}</Field>
              {ai.providers.length > 0 && (
                <Field label={t('ai.provider')}>{(id) => (
                  <select id={id} value={ai.activeId ?? ''} onChange={(e) => dispatch({ type: 'ai/settings', patch: { activeId: e.target.value || null } })}>
                    {ai.providers.map((p) => <option key={p.id} value={p.id}>{p.name}{p.model ? ` · ${p.model}` : ''}</option>)}
                  </select>
                )}</Field>
              )}
            </div>
            {provider ? <p className="hint">{t(outside ? 'ai.whereOutside' : 'ai.whereLocal')}</p> : (
              <div className="notice" role="status">
                <span>{t('ai.noProvider')}</span>
                <button type="button" className="button small" onClick={settings}>{t('ai.openSettings')}</button>
              </div>
            )}
            <fieldset className="field">
              <legend>{t('ai.sees')}</legend>
              <div className="ai-parts">
                {AI_PARTS.map((part) => (
                  <label key={part} className="inline-check">
                    <input type="checkbox" checked={parts.includes(part) && allowed(part)} disabled={!allowed(part)} onChange={(e) => setParts(e.target.checked ? [...parts, part] : parts.filter((p) => p !== part))} />
                    <span>{t(`ai.part.${part}` as Key)}</span>
                  </label>
                ))}
              </div>
              {outside && !ai.sensitiveConsent && <p className="hint">{t('ai.sensitiveOff')}</p>}
            </fieldset>
            {doc && (
              <p className="notice">
                <span>{t('ai.docAttached', { title: doc.title, n: Math.min(doc.text.length, AI_LIMITS.document).toLocaleString(i18n.locale) })}</span>
                <button type="button" className="button small" onClick={() => setDoc(null)}>{t('ai.docRemove')}</button>
              </p>
            )}
            <div className="actions">
              <button type="button" className="button small" aria-expanded={showSent} onClick={() => setShowSent(!showSent)}>{t(showSent ? 'ai.hideSent' : 'ai.showSent')}</button>
            </div>
            {showSent && <textarea className="ai-sent" readOnly rows={10} aria-label={t('ai.sentLabel')} value={systemPrompt(mode, context.text, doc?.text ?? '')} />}

            <div className="ai-messages">
              {(current?.messages ?? []).map((m) => {
                const parsed = m.role === 'assistant' ? splitThinking(m.text) : { reasoning: '', answer: m.text };
                const shown = m.role === 'assistant' ? splitAnswer(parsed.answer).text : m.text;
                return (
                  <article key={m.id} className={`ai-msg ai-${m.role}`} aria-label={t(m.role === 'user' ? 'ai.you' : 'ai.assistant')}>
                    <p className="ai-who">{t(m.role === 'user' ? 'ai.you' : 'ai.assistant')}</p>
                    {shown && <div className="ai-text">{shown}</div>}
                    {parsed.reasoning && <details><summary>{t('ai.reasoning')}</summary><div className="ai-text muted">{parsed.reasoning}</div></details>}
                    {m.role === 'user' && (m.shared?.length || m.document) && <p className="hint">{t('ai.sharedWith', { parts: [...(m.shared ?? []).map((p) => t(`ai.part.${p}` as Key)), ...(m.document ? [m.document] : [])].join(', ') })}</p>}
                    {m.error && <p className={m.error === 'stopped' ? 'hint' : 'notice error'} role="status">{t(aiErrorKey(m.error))}{m.detail ? ` ${m.detail}` : ''}</p>}
                    {m.stats && <p className="hint ai-stats">{t(m.stats.estimated ? 'ai.statsAbout' : 'ai.stats', { tps: m.stats.tps.toLocaleString(i18n.locale), ttft: (m.stats.ttftMs / 1000).toLocaleString(i18n.locale, { maximumFractionDigits: 1 }), tokens: m.stats.tokens, model: m.stats.model })}</p>}
                    {m.role === 'assistant' && current && <Suggestions chatId={current.id} message={m} />}
                  </article>
                );
              })}
              {live && (
                <article className="ai-msg ai-assistant" aria-label={t('ai.assistant')} aria-busy="true">
                  <p className="ai-who">{t('ai.assistant')}</p>
                  <div className="ai-text">{splitAnswer(live.answer).text || t('ai.thinking')}</div>
                </article>
              )}
              {!current && pending === null && (
                <div className="ai-quick">
                  <p className="muted">{t(`ai.about.${mode}` as Key)}</p>
                  <div className="actions">
                    {[1, 2, 3].map((n) => <button key={n} type="button" className="button small wrap" onClick={() => quick(`ai.quick.${mode}.${n}` as Key)}>{t(`ai.quick.${mode}.${n}` as Key)}</button>)}
                  </div>
                </div>
              )}
              <div ref={end} />
            </div>
          </div>
          <form className="ai-form" onSubmit={(e) => void send(e)}>
            {notice && <p className="notice" role="alert">{notice} <button type="button" className="link" onClick={settings}>{t('ai.openSettings')}</button></p>}
            <Field label={t('ai.ask')}>{(id) => <textarea id={id} ref={box} rows={3} value={input} maxLength={AI_LIMITS.message} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void send(e); }} />}</Field>
            <div className="actions">
              {pending === null
                ? <button type="submit" className="button primary" disabled={!input.trim()}>{t('ai.send')}</button>
                : <button type="button" className="button" onClick={() => stop.current?.abort()}>{t('ai.stop')}</button>}
              {pending !== null && <span className="muted" role="status">{t('ai.generating')}</span>}
            </div>
            <p className="hint">{t('ai.sendHint')}</p>
          </form>
        </>
      )}
    </aside>
  );
}
