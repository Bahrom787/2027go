import { useEffect, useState } from 'react';
import type { Key } from '../i18n';
import { applyUpdate, checkForUpdate, isInstalled, platform, promptInstall, pwaState } from '../pwa/pwa';
import { useStore } from '../state/store';
import { usePwa } from './hooks';

export { usePwa } from './hooks';

declare const __APP_VERSION__: string;


/** The app itself: its version, work without a network, installation and updates. */
export function AppPanel() {
  const { i18n } = useStore();
  const { t } = i18n;
  const { state, promptable } = usePwa();
  const [installed, setInstalled] = useState(false);
  const [said, setSaid] = useState('');
  useEffect(() => {
    setInstalled(isInstalled());
  }, []);
  const check = async () => {
    setSaid(t('app.checking'));
    const reached = await checkForUpdate();
    // The worker reports a found version by itself; here only "nothing new" and "no connection" are told.
    setSaid(!reached ? t('app.checkOffline') : pwaState() === 'update' ? '' : t('app.upToDate'));
  };
  const where = platform();
  return (
    <section className="panel" aria-labelledby="app-panel">
      <h2 id="app-panel">{t('app.title')}</h2>
      <ul className="facts">
        <li><span className="muted">{t('app.version')}</span><span>{__APP_VERSION__}</span></li>
        <li><span className="muted">{t('app.offline')}</span><span>{t(`app.offline.${state}` as Key)}</span></li>
        <li><span className="muted">{t('app.installed')}</span><span>{t(installed ? 'app.installedYes' : 'app.installedNo')}</span></li>
      </ul>
      {state === 'update' && (
        <div className="notice" role="status">
          <span>{t('app.updateReady')}</span>
          <div className="actions"><button type="button" className="button primary small" onClick={applyUpdate}>{t('app.updateNow')}</button></div>
        </div>
      )}
      {state !== 'off' && state !== 'update' && (
        <div className="actions">
          <button type="button" className="button small" onClick={() => void check()}>{t('app.check')}</button>
          {said && <span className="muted" role="status">{said}</span>}
        </div>
      )}
      <p className="hint">{t('app.updateHint')}</p>
      {!installed && (
        <>
          <h3>{t('app.install')}</h3>
          {promptable && (
            <div className="actions">
              <button type="button" className="button primary" onClick={() => void promptInstall().then((yes) => yes && setInstalled(true))}>{t('app.installNow')}</button>
            </div>
          )}
          <ul className="hint-list">
            <li>{t(`app.how.${where}` as Key)}</li>
            {where !== 'desktop' && <li>{t('app.how.desktop')}</li>}
            {where !== 'ios' && <li>{t('app.how.ios')}</li>}
            {where !== 'android' && <li>{t('app.how.android')}</li>}
          </ul>
        </>
      )}
      <ul className="hint-list">
        <li>{t('app.note.device')}</li>
        <li>{t('app.note.install')}</li>
        <li>{t('app.note.ios')}</li>
      </ul>
    </section>
  );
}
