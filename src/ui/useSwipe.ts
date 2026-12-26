import { useRef } from 'react';

/**
 * A horizontal swipe with a finger or a pen: left goes forward, right goes back. A vertical scroll, a mouse drag
 * and a drag that started on a drag handle are left alone, so moving tasks and scrolling keep working.
 */
export function useSwipe(onForward: () => void, onBack: () => void) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  return {
    onPointerDown: (event: React.PointerEvent) => {
      const handle = (event.target as HTMLElement).closest('.grip, [data-drag]');
      start.current = event.pointerType === 'mouse' || handle ? null : { x: event.clientX, y: event.clientY, t: Date.now() };
    },
    onPointerUp: (event: React.PointerEvent) => {
      const from = start.current;
      start.current = null;
      if (!from) return;
      const dx = event.clientX - from.x;
      const dy = event.clientY - from.y;
      if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6 || Date.now() - from.t > 800) return;
      if (dx < 0) onForward();
      else onBack();
    },
    onPointerCancel: () => {
      start.current = null;
    },
  };
}
