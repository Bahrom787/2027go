import { progressOf, upcomingAdmission } from '../domain/admission';
import type { University } from '../domain/types';
import { useStore } from '../state/store';

/** The nearest deadlines and how far each application has come, for the home screen. */
export function AdmissionTile({ onOpen }: { onOpen: () => void }) {
  const { data, today, i18n } = useStore();
  const { t } = i18n;
  const { admission } = data;
  const next = upcomingAdmission(admission, today).slice(0, 3);
  return (
    <div className="tile-inner">
      <header>
        <h2 id="tile-admission">{t('widget.admission')}</h2>
        <button type="button" className="link" onClick={onOpen}>
          {t('adm.open')}
        </button>
      </header>
      {admission.universities.length === 0 ? (
        <p className="muted">{t('adm.tileEmpty')}</p>
      ) : (
        <>
          {next.length === 0 ? (
            <p className="muted">{t('adm.tileNoDeadlines')}</p>
          ) : (
            <ul className="agenda-list">
              {next.map(({ deadline, university, days }) => (
                <li key={deadline.id}>
                  <span className="agenda-time">{i18n.date(deadline.date, { day: 'numeric', month: 'short' })}</span>
                  <span>
                    {university.name}: {deadline.title}
                    <span className="muted"> · {days === 0 ? t('adm.todayIs') : t('adm.daysLeft', { n: days })}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {admission.universities.map((u: University) => {
            const p = progressOf(admission, u.id);
            return (
              <p key={u.id} className="muted">
                {u.name}: {p.total > 0 ? t('adm.progress', { done: p.done, total: p.total }) : t('adm.progressNone')}
              </p>
            );
          })}
        </>
      )}
    </div>
  );
}
