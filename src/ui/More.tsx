import { type ReactNode, useState } from 'react';
import { useStore } from '../state/store';

/**
 * Long lists are drawn in portions: the first `step` items, then more on request. Searching, filtering,
 * export and every count still work on the whole list; only the drawing is spread out.
 */
export function useMore<T>(items: readonly T[], step = 60): { shown: readonly T[]; more: ReactNode } {
  const { t } = useStore().i18n;
  const [limit, setLimit] = useState(step);
  const rest = items.length - limit;
  return {
    shown: rest > 0 ? items.slice(0, limit) : items,
    more:
      rest > 0 ? (
        <div className="actions more-row">
          <button type="button" className="button" onClick={() => setLimit(limit + step)}>
            {t('more.show', { n: Math.min(step, rest), left: rest })}
          </button>
        </div>
      ) : null,
  };
}
