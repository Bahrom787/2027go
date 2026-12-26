// Loaded on demand with the texts of the sections it names.
import '../i18n/ru.more';
import type { Key } from '../i18n';
import { type View, useStore } from '../state/store';

/**
 * Where the person is: Home › section › tab (or the date in the calendar). The section is a link back to it;
 * the last part is the current page. Hidden tabs are never named.
 */
export default function Breadcrumbs() {
  const store = useStore();
  const { route, i18n, go, data } = store;
  const { t } = i18n;
  const view = route.view;
  if (view === 'home') return null;
  const hidden = data.settings.hiddenSections;
  const tabs: Partial<Record<View, [string, string]>> = {
    study: ['st.tab', store.studyTab],
    life: ['life.tab', store.lifeTab],
    goals: ['goals.tab', store.goalsTab],
    dev: ['dev.tab', store.devTab],
    kb: ['kb.tab', store.kbTab],
    tools: ['tools.tab', store.toolsTab],
  };
  const tab = tabs[view];
  const last = view === 'calendar'
    ? `${t(`cal.mode.${route.mode}` as Key)}, ${i18n.date(route.date, { day: 'numeric', month: 'long' })}`
    : tab?.[1] && !hidden.includes(`${view}.${tab[1]}`) ? t(`${tab[0]}.${tab[1]}` as Key) : null;
  const href = (to: View) => `#/${to}/${route.date}/${route.mode}`;
  return (
    <nav className="crumbs" aria-label={t('crumbs.label')}>
      <ol>
        <li><a href={href('home')} onClick={(e) => { e.preventDefault(); go('home'); }}>{t('nav.home')}</a></li>
        {last ? (
          <>
            <li><a href={href(view)} onClick={(e) => { e.preventDefault(); go(view); }}>{t(`nav.${view}`)}</a></li>
            <li aria-current="page">{last}</li>
          </>
        ) : (
          <li aria-current="page">{t(`nav.${view}`)}</li>
        )}
      </ol>
    </nav>
  );
}
