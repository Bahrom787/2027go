import { examKindName } from '../domain/exams';
import type { Exam } from '../domain/types';
import { clock } from '../domain/time';
import { useStore } from '../state/store';

/** Exams as a short list: date (when asked), time, title, place and whether the date is confirmed. */
export function ExamList({ exams, withDate = false, onOpen }: { exams: readonly Exam[]; withDate?: boolean; onOpen?: () => void }) {
  const { i18n } = useStore();
  const { t } = i18n;
  if (exams.length === 0) return null;
  return (
    <ul className="exam-list" aria-label={t('exam.title')}>
      {exams.map((e) => (
        <li key={e.id}>
          <span className="tag">{t('exam.tag')}</span>
          {withDate && <span>{i18n.date(e.date, { day: 'numeric', month: 'long' })}</span>}
          {e.time && <span className="agenda-time">{clock(e.time)}</span>}
          <strong className="grow">{examKindName(e) && !e.title.includes(examKindName(e)) ? `${examKindName(e)}: ${e.title}` : e.title}</strong>
          {e.place && <span className="muted">{e.place}</span>}
          <span className={e.confirmed ? 'tag' : 'tag unconfirmed'}>{t(e.confirmed ? 'exam.confirmed' : 'exam.unconfirmed')}</span>
          {onOpen && (
            <button type="button" className="link" onClick={onOpen}>
              {t('exam.edit')}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
