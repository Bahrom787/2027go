import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { allowFolder, AUTO_KEEP, autoName, canPickFolder, clearAuto, disableAuto, enableAuto, folderState, listAuto, loadAuto, pickFolder, readAuto, runAuto, setFolder, type AutoSetup, type FolderState } from '../storage/autobackup';
import { canEncrypt, PASSWORD_MIN } from '../storage/crypto';
import { Field } from './controls';
import { downloadBlob } from './download';

/** Makes today's automatic copy when the app opens and again when the day changes while it stays open. */
export function useAutoBackup() {
  const { data, today } = useStore();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((n) => n + 1), 30 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);
  // The copy is made from the data as it is at that moment; later edits of the same day wait for tomorrow's copy.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a copy is made once a day, not on every change of the data
  useEffect(() => {
    void runAuto(data, today);
  }, [today, tick]);
}

/** Settings of automatic encrypted copies: on or off, the password, the folder, and the copies that exist. */
export function AutoBackupPanel() {
  const { data, today, i18n } = useStore();
  const { t } = i18n;
  const [setup, setSetup] = useState<AutoSetup | null | undefined>(undefined);
  const [state, setState] = useState<FolderState>('none');
  const [days, setDays] = useState<string[]>([]);
  const [pass, setPass] = useState({ first: '', second: '' });
  const [setting, setSetting] = useState(false);
  const [said, setSaid] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const refresh = useCallback(async () => {
    const loaded = await loadAuto();
    setSetup(loaded);
    setState(await folderState(loaded));
    setDays(await listAuto());
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  if (!canEncrypt() || setup === undefined) return null;
  const date = (day: string) => i18n.date(day, { day: 'numeric', month: 'long', year: 'numeric' });
  const copyNow = async () => {
    const result = await runAuto(data, today);
    await refresh();
    setSaid(result === 'failed' ? { text: t('ab.failed'), tone: 'error' } : result === 'saved-browser-only' ? { text: t('ab.browserOnly'), tone: 'error' } : { text: t(result === 'fresh' ? 'ab.fresh' : result === 'nothing' || result === 'off' ? 'ab.nothing' : 'ab.saved'), tone: 'ok' });
  };
  const enable = async () => {
    if (pass.first.length < PASSWORD_MIN) return setSaid({ text: t('bk.passShort', { n: PASSWORD_MIN }), tone: 'error' });
    if (pass.first !== pass.second) return setSaid({ text: t('bk.passDiffer'), tone: 'error' });
    await enableAuto(pass.first);
    setPass({ first: '', second: '' });
    setSetting(false);
    setSaid(null);
    await copyNow();
  };
  const save = async (day: string) => {
    const blob = await readAuto(day);
    if (blob) downloadBlob(blob, autoName(day));
  };
  return (
    <section className="stack sub-form" aria-labelledby="auto-backup">
      <h3 id="auto-backup">{t('ab.title')}</h3>
      <p className="hint">{t('ab.hint', { n: AUTO_KEEP })}</p>
      {!setup && !setting && <div className="actions"><button type="button" className="button small wrap" onClick={() => setSetting(true)}>{t('ab.setup')}</button></div>}
      {!setup && setting && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void enable(); }}>
          <div className="plan-form">
            <Field label={t('ab.pass')} hint={t('bk.passHint', { n: PASSWORD_MIN })}>{(id) => <input id={id} type="password" autoComplete="new-password" value={pass.first} onChange={(e) => setPass({ ...pass, first: e.target.value })} />}</Field>
            <Field label={t('ab.passAgain')}>{(id) => <input id={id} type="password" autoComplete="new-password" value={pass.second} onChange={(e) => setPass({ ...pass, second: e.target.value })} />}</Field>
          </div>
          <div className="actions">
            <button type="submit" className="button wrap">{t('ab.enable')}</button>
            <button type="button" className="button wrap" onClick={() => { setSetting(false); setPass({ first: '', second: '' }); setSaid(null); }}>{t('common.cancel')}</button>
          </div>
        </form>
      )}
      {setup && (
        <>
          <ul className="facts">
            <li><span className="muted">{t('ab.state')}</span><span>{t('ab.on')}</span></li>
            <li><span className="muted">{t('ab.last')}</span><span>{days[0] ? date(days[0]) : t('ab.none')}</span></li>
            <li><span className="muted">{t('ab.folder')}</span><span>{setup.folder ? `${setup.folder.name} — ${t(`ab.folder.${state}`)}` : t(canPickFolder() ? 'ab.folder.none' : 'ab.folder.unsupported')}</span></li>
          </ul>
          <div className="actions">
            <button type="button" className="button small wrap" onClick={() => void copyNow()}>{t('ab.now')}</button>
            {canPickFolder() && <button type="button" className="button small wrap" onClick={() => void pickFolder().then((ok) => (ok ? copyNow() : refresh()))}>{t(setup.folder ? 'ab.folderChange' : 'ab.folderPick')}</button>}
            {setup.folder && state === 'ask' && <button type="button" className="button small wrap" onClick={() => void allowFolder(setup).then(refresh)}>{t('ab.folderAllow')}</button>}
            {setup.folder && <button type="button" className="button small wrap" onClick={() => void setFolder(null).then(refresh)}>{t('ab.folderDrop')}</button>}
            <button type="button" className="button small wrap" onClick={() => void disableAuto().then(refresh)}>{t('ab.disable')}</button>
          </div>
          {!setup.folder && <p className="hint">{t(canPickFolder() ? 'ab.folderWhy' : 'ab.noFolderHere')}</p>}
        </>
      )}
      {days.length > 0 && (
        <>
          <ul className="rows">
            {days.map((day) => (
              <li key={day} className="row-line">
                <span>{date(day)}</span>
                <button type="button" className="button small wrap" aria-label={t('ab.saveOf', { date: date(day) })} onClick={() => void save(day)}>{t('ab.save')}</button>
              </li>
            ))}
          </ul>
          <div className="actions">
            <button type="button" className="button small wrap" onClick={() => void clearAuto().then(refresh)}>{t('ab.clear')}</button>
          </div>
        </>
      )}
      {said && <p className={said.tone === 'ok' ? 'notice' : 'notice error'} role="status">{said.text}</p>}
    </section>
  );
}
