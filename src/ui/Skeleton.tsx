import { useStore } from '../state/store';

/** The shape of a screen while its code arrives: a heading and a few panels, quiet and without moving parts when motion is off. */
export function Skeleton() {
  const { t } = useStore().i18n;
  return (
    <div className="skeleton" role="status" aria-label={t('app.loading')}>
      <span className="skeleton-line wide" />
      <span className="skeleton-block" />
      <span className="skeleton-block short" />
    </div>
  );
}
