import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface MenuItem {
  label: string;
  run: () => void;
  danger?: boolean;
}

/**
 * A small menu of actions that already exist elsewhere on the screen, opened by a right click, a long press of a
 * finger, Shift+F10 or the menu key. Arrows move, Enter chooses, Esc closes and gives the focus back.
 */
export function ContextMenu({ label, items, at, onClose }: { label: string; items: MenuItem[]; at: { x: number; y: number }; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  const back = useRef<Element | null>(document.activeElement);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(at.x, window.innerWidth - width - 8)), y: Math.max(8, Math.min(at.y, window.innerHeight - height - 8)) });
    el.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [at]);
  useEffect(() => {
    const close = (event: Event) => {
      if (ref.current?.contains(event.target as Node)) return;
      onClose();
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('resize', onClose);
    const target = back.current;
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('resize', onClose);
      if (target instanceof HTMLElement && target.isConnected) target.focus();
    };
  }, [onClose]);
  const onKeyDown = (event: React.KeyboardEvent) => {
    const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const move = (i: number) => buttons[(i + buttons.length) % buttons.length]?.focus();
    if (event.key === 'ArrowDown') move(at + 1);
    else if (event.key === 'ArrowUp') move(at - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(buttons.length - 1);
    else if (event.key === 'Escape' || event.key === 'Tab') onClose();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div ref={ref} className="context-menu" role="menu" aria-label={label} style={{ left: pos.x, top: pos.y }} onKeyDown={onKeyDown}>
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          tabIndex={-1}
          className={item.danger ? 'danger' : undefined}
          onClick={() => {
            onClose();
            item.run();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

/** Opening a context menu by right click, a long press (no movement for half a second) or the keyboard. */
export function useContextMenu<T>() {
  const [menu, setMenu] = useState<{ of: T; at: { x: number; y: number } } | null>(null);
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  const opener = (of: T) => ({
    onContextMenu: (event: React.MouseEvent) => {
      event.preventDefault();
      cancel();
      setMenu({ of, at: { x: event.clientX, y: event.clientY } });
    },
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault();
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        setMenu({ of, at: { x: box.left + 16, y: box.bottom - 4 } });
      }
    },
    onPointerDown: (event: React.PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      const { clientX: x, clientY: y } = event;
      cancel();
      press.current = { x, y, timer: window.setTimeout(() => setMenu({ of, at: { x, y } }), 550) };
    },
    onPointerMove: (event: React.PointerEvent) => {
      if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 10) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
  });
  return { menu, opener, close: () => setMenu(null) };
}
