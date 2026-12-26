import { useEffect, useRef, useState } from 'react';
import type { Key } from '../i18n';
import { type View, useStore } from '../state/store';
import { Modal } from './Modal';

/** "g" and then a letter opens a section, by the physical key, in any keyboard layout. */
const GO: Record<string, View> = { KeyH: 'home', KeyC: 'calendar', KeyT: 'tasks', KeyG: 'goals', KeyS: 'study', KeyL: 'life', KeyP: 'dev', KeyK: 'kb', KeyI: 'tools', Comma: 'settings' };
const LETTER: Record<string, string> = { KeyH: 'H', KeyC: 'C', KeyT: 'T', KeyG: 'G', KeyS: 'S', KeyL: 'L', KeyP: 'P', KeyK: 'K', KeyI: 'I', Comma: ',' };

const editable = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/**
 * Keyboard shortcuts of the whole app: undo and redo of changes, "g" + letter for sections, "?" for the list.
 * Inside a text field the keys keep their usual meaning; Ctrl+K and the assistant's key are handled elsewhere.
 */
export function Shortcuts() {
  const { i18n, undo, redo, go, data } = useStore();
  const { t } = i18n;
  const [toast, setToast] = useState<'undone' | 'redone' | null>(null);
  const [help, setHelp] = useState(false);
  const pendingGo = useRef(0);
  const hidden = data.settings.hiddenSections;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || editable(event.target) || document.querySelector('.modal')) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && !event.altKey && (event.code === 'KeyZ' || event.code === 'KeyY')) {
        const back = event.code === 'KeyZ' && !event.shiftKey;
        if (back ? undo() : redo()) {
          event.preventDefault();
          setToast(back ? 'undone' : 'redone');
        }
        return;
      }
      if (mod || event.altKey) return;
      if (event.key === '?') {
        event.preventDefault();
        setHelp(true);
        return;
      }
      if (event.code === 'KeyG' && Date.now() - pendingGo.current > 1500) {
        pendingGo.current = Date.now();
        return;
      }
      const view = GO[event.code];
      if (view && Date.now() - pendingGo.current <= 1500) {
        pendingGo.current = 0;
        if (view === 'home' || view === 'settings' || !hidden.includes(view)) {
          event.preventDefault();
          go(view);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, go, hidden]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  return (
    <>
      {toast && (
        <div className="toast-undo" role="status">
          <span>{t(toast === 'undone' ? 'undo.done' : 'undo.redone')}</span>
          <button type="button" className="button small" onClick={() => { if (toast === 'undone' ? redo() : undo()) setToast(toast === 'undone' ? 'redone' : 'undone'); }}>
            {t(toast === 'undone' ? 'undo.redo' : 'undo.undo')}
          </button>
        </div>
      )}
      {help && (
        <Modal title={t('keys.title')} onClose={() => setHelp(false)}>
          <dl className="shortcuts">
            <dt><kbd>Ctrl</kbd> + <kbd>K</kbd></dt><dd>{t('keys.search')}</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>Z</kbd></dt><dd>{t('keys.undo')}</dd>
            <dt><kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd></dt><dd>{t('keys.redo')}</dd>
            {data.ai.enabled && <><dt><kbd>{data.ai.hotkey}</kbd></dt><dd>{t('ai.open')}</dd></>}
            {Object.entries(GO).map(([code, view]) => (
              <span key={code} style={{ display: 'contents' }}><dt><kbd>G</kbd> <kbd>{LETTER[code]}</kbd></dt><dd>{t(`nav.${view}` as Key)}</dd></span>
            ))}
            <dt><kbd>?</kbd></dt><dd>{t('keys.help')}</dd>
            <dt><kbd>Esc</kbd></dt><dd>{t('keys.close')}</dd>
          </dl>
          <p className="hint">{t('keys.mac')}</p>
        </Modal>
      )}
    </>
  );
}
