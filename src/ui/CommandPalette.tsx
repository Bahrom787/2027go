// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { clampToYear } from '../domain/dates';
import { newId } from '../domain/defaults';
import { fold, searchAll, type Hit } from '../domain/search';
import { inboxTask, TOOL_TABS, type ToolTab } from '../domain/tools';
import type { Key } from '../i18n';
import { type View, useStore } from '../state/store';
import { local } from '../storage/db';
import { Icon } from './Icon';
import { Modal } from './Modal';

/** The device remembers whether the private diary may appear in search results. Off unless the person turns it on. */
export const DIARY_SEARCH = 'diary-search';

interface Item {
  id: string;
  label: string;
  hint: string;
  run: () => void;
}

/**
 * Search everywhere and quick commands, opened with Ctrl+K (⌘K on a Mac) or the "Search" button. Nothing here changes
 * a record without the person choosing an action; navigation and theme switching take effect at once.
 */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const store = useStore();
  const { data, dispatch, today, i18n, go, openTools, openReview, setLifeTab, setGoalsTab, openKb, setKbTab, openProject, setAiOpen, undo, redo, canUndo, canRedo } = store;
  const { t } = i18n;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [diary, setDiary] = useState(false);
  const [done, setDone] = useState('');
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const day = clampToYear(today);
  const hidden = data.settings.hiddenSections;
  const visible = (view: string) => !hidden.includes(view);

  useEffect(() => {
    void local.get<boolean>(DIARY_SEARCH).then((on) => setDiary(on === true));
  }, []);

  const finish = (action: () => void) => {
    action();
    onClose();
  };
  const open = (hit: Hit) => {
    const target = hit.target;
    if (target.view === 'tools' && target.tab) return openTools(target.tab as ToolTab, target.id);
    if (target.view === 'calendar') return go('calendar', target.date, target.date ? 'day' : undefined);
    if (target.view === 'life') setLifeTab('notes');
    if (target.view === 'goals') setGoalsTab('goals');
    if (target.view === 'kb') {
      if (hit.kind === 'kbNote') return openKb({ type: 'note', id: hit.id });
      if (hit.kind === 'material') return openKb({ type: 'material', id: hit.id });
      setKbTab('quotes');
    }
    if (target.view === 'dev' && target.id) return openProject(target.id);
    go(target.view);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: recomputed from what the person types and the records; the store's functions are stable for this purpose
  const items = useMemo<Item[]>(() => {
    const text = query.trim();
    const views: View[] = ['home', 'calendar', 'tasks', 'goals', 'study', 'life', 'dev', 'kb', 'tools', 'settings'];
    const commands: Item[] = [
      ...views.filter((v) => v === 'home' || v === 'settings' || visible(v)).map((v) => ({ id: `go-${v}`, label: t('cp.go', { section: t(`nav.${v}`) }), hint: t('cp.section'), run: () => go(v) })),
      ...(visible('tools') ? TOOL_TABS.filter((tab) => visible(`tools.${tab}`)).map((tab) => ({ id: `tool-${tab}`, label: t(`tools.tab.${tab}` as Key), hint: t('nav.tools'), run: () => openTools(tab) })) : []),
      ...(visible('goals') ? (['day', 'week', 'month', 'year'] as const).map((kind) => ({ id: `review-${kind}`, label: t(`rv.open.${kind}`), hint: t('goals.tab.reviews'), run: () => openReview(kind, day) })) : []),
      ...(['light', 'dark', 'system'] as const).map((theme) => ({ id: `theme-${theme}`, label: t('cp.theme', { theme: t(`settings.theme.${theme}`) }), hint: t('settings.title'), run: () => dispatch({ type: 'settings/update', patch: { theme } }) })),
      { id: 'locale', label: data.settings.locale === 'ru' ? 'English interface' : 'Русский интерфейс', hint: t('settings.language'), run: () => dispatch({ type: 'settings/update', patch: { locale: data.settings.locale === 'ru' ? 'en' : 'ru' } }) },
      ...(data.ai.enabled ? [{ id: 'ai', label: t('ai.open'), hint: t('cp.assistant'), run: () => setAiOpen(true) }] : []),
      ...(canUndo ? [{ id: 'undo', label: t('undo.command'), hint: 'Ctrl+Z', run: () => void undo() }] : []),
      ...(canRedo ? [{ id: 'redo', label: t('undo.commandRedo'), hint: 'Ctrl+Shift+Z', run: () => void redo() }] : []),
    ];
    if (!text) return commands;
    const words = fold(text).split(' ');
    const matching = commands.filter((c) => words.every((w) => fold(c.label).includes(w)));
    const capture: Item[] = [
      ...(visible('tools') && visible('tools.dump') ? [{ id: 'capture', label: t('cp.capture', { text }), hint: t('tools.tab.dump'), run: () => {
        dispatch({ type: 'tools/save', list: 'dump', item: { id: newId(), text, createdAt: day } });
        setDone(t('cp.captured'));
      } }] : []),
      ...(visible('tasks') ? [{ id: 'inbox', label: t('cp.inbox', { text }), hint: t('nav.tasks'), run: () => {
        dispatch({ type: 'task/add', task: inboxTask(newId(), text, day) });
        setDone(t('cp.added'));
      } }] : []),
    ];
    const hits = searchAll(data, text, { diary, today: day, limit: 30 })
      .filter((hit) => visible(hit.target.view) && (hit.target.view !== 'tools' || !hit.target.tab || visible(`tools.${hit.target.tab}`)))
      .map((hit) => ({ id: `hit-${hit.kind}-${hit.id}`, label: hit.title, hint: [t(`cp.kind.${hit.kind}` as Key), hit.date ? i18n.date(hit.date, { day: 'numeric', month: 'short' }) : '', hit.snippet].filter(Boolean).join(' · '), run: () => open(hit) }));
    return [...matching, ...hits, ...capture];
  }, [query, data, diary, i18n]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new query starts again at the first result
  useEffect(() => setActive(0), [query]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the chosen option is kept in view whenever it changes
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (item: Item | undefined) => {
    if (!item) return;
    if (item.id === 'capture' || item.id === 'inbox') {
      item.run();
      setQuery('');
      return;
    }
    finish(item.run);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => Math.min(items.length - 1, i + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(items[active]);
    }
  };
  const optionId = (index: number) => `${listId}-${index}`;

  return (
    <Modal title={t('cp.title')} onClose={onClose}>
      <div className="palette">
        <div className="palette-field">
          <Icon name="search" size={18} />
          <input
            type="text"
            role="combobox"
            aria-label={t('cp.placeholder')}
            aria-expanded={items.length > 0}
            aria-controls={listId}
            aria-activedescendant={items.length > 0 ? optionId(active) : undefined}
            aria-autocomplete="list"
            placeholder={t('cp.placeholder')}
            value={query}
            maxLength={200}
            onChange={(e) => {
              setQuery(e.target.value);
              setDone('');
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        {done && <p className="notice" role="status">{done}</p>}
        <div id={listId} ref={list} role="listbox" aria-label={t('cp.results')} className="palette-list">
          {items.map((item, index) => (
            // The options are chosen from the text field (arrow keys and Enter, aria-activedescendant), so they take no focus themselves.
            // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard handling is on the combobox field
            // biome-ignore lint/a11y/useFocusableInteractive: in the combobox pattern the options are not focusable
            <div key={item.id} id={optionId(index)} role="option" aria-selected={index === active} className={index === active ? 'palette-option active' : 'palette-option'} onMouseEnter={() => setActive(index)} onClick={() => choose(item)}>
              <span className="palette-label">{item.label}</span>
              <span className="palette-hint">{item.hint}</span>
            </div>
          ))}
        </div>
        {query.trim() && items.length === 0 && <p className="muted">{t('cp.none')}</p>}
        <p className="hint">{t(diary ? 'cp.diaryOn' : 'cp.diaryOff')}</p>
      </div>
    </Modal>
  );
}
