import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';

interface DragState {
  id: string;
  /** Value of `data-drop` of the target under the pointer, if any. */
  over: string | null;
  dx: number;
  dy: number;
}

/**
 * Dragging with Pointer Events, so a mouse, a pen and a finger all work the same way.
 * The thing is picked up by its handle and dropped on any element that carries `data-drop`.
 * Every place that uses this also offers the same action without dragging, for the keyboard.
 */
export function useDropDrag(onDrop: (id: string, target: string) => void) {
  const [state, setState] = useState<DragState | null>(null);
  const start = useRef({ x: 0, y: 0 });
  const targetAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('[data-drop]')?.getAttribute('data-drop') ?? null;

  const handle = (id: string, label: string) => ({
    type: 'button' as const,
    className: 'grip',
    'aria-label': label,
    title: label,
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = { x: e.clientX, y: e.clientY };
      setState({ id, over: null, dx: 0, dy: 0 });
    },
    onPointerMove: (e: PointerEvent) => {
      if (state?.id !== id) return;
      setState({ id, over: targetAt(e.clientX, e.clientY), dx: e.clientX - start.current.x, dy: e.clientY - start.current.y });
    },
    onPointerUp: (e: PointerEvent) => {
      if (state?.id !== id) return;
      const target = targetAt(e.clientX, e.clientY);
      setState(null);
      if (target !== null) onDrop(id, target);
    },
    onPointerCancel: () => setState(null),
  });

  /** Style of the thing being dragged: it follows the pointer and lets the pointer see what is under it. */
  const style = (id: string): CSSProperties | undefined =>
    state?.id === id ? { transform: `translate(${state.dx}px, ${state.dy}px)`, zIndex: 5, pointerEvents: 'none', position: 'relative' } : undefined;

  return { handle, style, over: state?.over ?? null, dragging: state?.id ?? null };
}
