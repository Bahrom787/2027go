import { useState } from 'react';
import { isSealed, pairsFor, protectedOf } from '../domain/vault';
import { sealStoredCopies } from '../storage/vaultCopies';
import { useStore } from '../state/store';
import { createVault, currentKey, keyOf, lockVault, openText, rememberKey, sealText, VAULT_PASSWORD_MIN } from '../storage/vault';
import { Field } from './controls';
import { Unlock, useVault } from './vault';

const LOCKS = [1, 5, 15, 60] as const;

/**
 * Password protection of private texts. It is real encryption of the texts, not a curtain over the screen, and it
 * says exactly what it covers: the texts of the diary, the wellbeing journal, letters and personal notes.
 */
export function VaultPanel() {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const vault = data.vault;
  const { on, unlocked } = useVault();
  const [pass, setPass] = useState({ old: '', first: '', second: '' });
  const [agree, setAgree] = useState(false);
  const [lock, setLock] = useState<number>(vault?.lockMinutes ?? 15);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [mode, setMode] = useState<'idle' | 'change' | 'remove'>('idle');
  const valid = pass.first.length >= VAULT_PASSWORD_MIN && pass.first === pass.second;
  const reset = () => {
    setPass({ old: '', first: '', second: '' });
    setAgree(false);
    setMode('idle');
  };

  const enable = async () => {
    if (!valid || !agree) return;
    setBusy(t('vault.sealing'));
    const { vault: next, key } = await createVault(pass.first, lock);
    const pairs = await pairsFor(protectedOf(data), (text) => sealText(key, text), (text) => !isSealed(text));
    dispatch({ type: 'vault/apply', vault: next, pairs });
    rememberKey(next, key);
    // Older copies kept on this device get the same encryption.
    const copies = await sealStoredCopies(key, next);
    setBusy('');
    reset();
    setMessage({ text: [t('vault.enabled'), copies.sealed > 0 ? t('vault.copiesSealed', { n: copies.sealed }) : '', copies.unopened > 0 ? t('vault.copiesUnopened', { n: copies.unopened }) : ''].filter(Boolean).join(' '), tone: 'ok' });
  };
  const change = async () => {
    if (!vault || !valid) return;
    const key = currentKey(vault);
    if (!key || !(await keyOf(vault, pass.old))) return setMessage({ text: t('vault.wrong'), tone: 'error' });
    setBusy(t('vault.sealing'));
    const { vault: next, key: fresh } = await createVault(pass.first, vault.lockMinutes);
    let pairs: [string, string][];
    try {
      pairs = await pairsFor(protectedOf(data), async (text) => sealText(fresh, await openText(key, text)));
    } catch {
      setBusy('');
      return setMessage({ text: t('vault.broken'), tone: 'error' });
    }
    dispatch({ type: 'vault/apply', vault: next, pairs });
    rememberKey(next, fresh);
    setBusy('');
    reset();
    setMessage({ text: t('vault.changed'), tone: 'ok' });
  };
  const remove = async () => {
    const key = currentKey(vault);
    if (!vault || !key) return;
    setBusy(t('vault.opening'));
    let pairs: [string, string][];
    try {
      pairs = await pairsFor(protectedOf(data), (text) => openText(key, text), isSealed);
    } catch {
      setBusy('');
      return setMessage({ text: t('vault.broken'), tone: 'error' });
    }
    dispatch({ type: 'vault/apply', vault: null, pairs });
    lockVault();
    setBusy('');
    reset();
    setMessage({ text: t('vault.removed'), tone: 'ok' });
  };
  const setLockMinutes = (minutes: number) => {
    setLock(minutes);
    if (vault) dispatch({ type: 'vault/apply', vault: { ...vault, lockMinutes: minutes }, pairs: [] });
  };

  const passwords = (
    <>
      <Field label={t('vault.newPassword')} hint={t('vault.passwordHint', { n: VAULT_PASSWORD_MIN })}>{(id) => <input id={id} type="password" autoComplete="new-password" value={pass.first} onChange={(e) => setPass({ ...pass, first: e.target.value })} />}</Field>
      <Field label={t('vault.repeat')}>{(id) => <input id={id} type="password" autoComplete="new-password" value={pass.second} onChange={(e) => setPass({ ...pass, second: e.target.value })} />}</Field>
      {pass.second && pass.first !== pass.second && <p className="notice error" role="alert">{t('vault.mismatch')}</p>}
    </>
  );

  return (
    <section className="panel" aria-labelledby="vault-title">
      <h2 id="vault-title">{t('vault.title')}</h2>
      <p className="hint">{t('vault.what')}</p>
      <p className="hint">{t('vault.whatNot')}</p>
      {!on && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void enable(); }}>
          {passwords}
          <Field label={t('vault.lockAfter')}>{(id) => <select id={id} value={lock} onChange={(e) => setLock(Number(e.target.value))}>{LOCKS.map((m) => <option key={m} value={m}>{t('vault.minutes', { n: m })}</option>)}</select>}</Field>
          <label className="inline-check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>{t('vault.agree')}</span></label>
          <div className="actions"><button type="submit" className="button primary" disabled={!valid || !agree || busy !== ''}>{t('vault.enable')}</button></div>
        </form>
      )}
      {on && !unlocked && <Unlock />}
      {on && unlocked && (
        <div className="stack">
          <p className="notice" role="status">{t('vault.unlockedHere')}</p>
          <div className="actions">
            <button type="button" className="button" onClick={() => { lockVault(); setMessage(null); }}>{t('vault.lockNow')}</button>
            <button type="button" className="button" onClick={() => setMode(mode === 'change' ? 'idle' : 'change')}>{t('vault.change')}</button>
            <button type="button" className="button" onClick={() => setMode(mode === 'remove' ? 'idle' : 'remove')}>{t('vault.remove')}</button>
          </div>
          <Field label={t('vault.lockAfter')}>{(id) => <select id={id} value={vault?.lockMinutes ?? lock} onChange={(e) => setLockMinutes(Number(e.target.value))}>{LOCKS.map((m) => <option key={m} value={m}>{t('vault.minutes', { n: m })}</option>)}</select>}</Field>
          {mode === 'change' && (
            <form className="stack sub-form" onSubmit={(e) => { e.preventDefault(); void change(); }}>
              <Field label={t('vault.oldPassword')}>{(id) => <input id={id} type="password" autoComplete="current-password" value={pass.old} onChange={(e) => setPass({ ...pass, old: e.target.value })} />}</Field>
              {passwords}
              <div className="actions"><button type="submit" className="button primary" disabled={!valid || !pass.old || busy !== ''}>{t('vault.changeYes')}</button></div>
            </form>
          )}
          {mode === 'remove' && (
            <div className="confirm" role="alert">
              <p>{t('vault.removeAsk')}</p>
              <div className="actions">
                <button type="button" className="button" onClick={() => setMode('idle')}>{t('common.cancel')}</button>
                <button type="button" className="button primary" onClick={() => void remove()}>{t('vault.removeYes')}</button>
              </div>
            </div>
          )}
        </div>
      )}
      {busy && <p className="muted" role="status">{busy}</p>}
      {message && <p className={message.tone === 'error' ? 'notice error' : 'notice'} role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</p>}
      <p className="hint">{t('vault.sync')}</p>
      <p className="hint">{t('vault.copies')}</p>
    </section>
  );
}
