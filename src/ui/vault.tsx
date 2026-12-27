import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import type { JournalEntry } from '../domain/types';
import { hasPlainText, isSealed, marksLocked, marksText, openMarks, pairsFor, protectedOf, withMarks } from '../domain/vault';
import { useStore } from '../state/store';
import { currentKey, isUnlocked, keyOf, lockVault, openAll, opened, rememberKey, sealText, subscribeVault, vaultVersion } from '../storage/vault';
import { Field } from './controls';

/** The password protection as the screens see it: whether it is on, whether this device holds the key, and helpers. */
export function useVault() {
  const { data } = useStore();
  const vault = data.vault;
  useSyncExternalStore(subscribeVault, vaultVersion);
  const unlocked = isUnlocked(vault);
  return {
    on: vault !== null,
    unlocked,
    /** Shows a text: plain as it is, encrypted only while unlocked (and once opened). */
    read: (text: string) => (isSealed(text) ? (opened(text) ?? '') : text),
    /** Encrypts a text before saving it, when the protection is on and unlocked; otherwise returns it as it is. */
    seal: async (text: string) => {
      const key = currentKey(vault);
      return key ? sealText(key, text) : text;
    },
    /** Encrypts the mood and energy marks of an entry before saving it, the same way. */
    sealMarks: async (entry: JournalEntry) => {
      const key = currentKey(vault);
      return key ? withMarks(entry, await sealText(key, marksText(entry))) : entry;
    },
    unlock: async (password: string) => {
      if (!vault) return false;
      const key = await keyOf(vault, password);
      if (key) rememberKey(vault, key);
      return key !== null;
    },
    lock: lockVault,
  };
}

/** Opens the given encrypted texts in the background while unlocked; true once every one of them is open. */
export function useOpenTexts(texts: string[]): boolean {
  const { unlocked } = useVault();
  const sealed = texts.filter(isSealed);
  const key = sealed.join('|');
  // biome-ignore lint/correctness/useExhaustiveDependencies: the joined list stands for the list itself
  useEffect(() => {
    if (unlocked && sealed.length > 0) void openAll(sealed);
  }, [unlocked, key]);
  return sealed.every((text) => opened(text) !== undefined);
}

/**
 * The wellbeing journal as screens use it: marks opened while the device is unlocked. `locked` is true while some
 * marks stay encrypted here (the protection is locked, or they are still being opened): screens then say so instead
 * of showing them as missing.
 */
export function useJournal(): { journal: JournalEntry[]; locked: boolean } {
  const { data } = useStore();
  const { read } = useVault();
  useOpenTexts(data.life.journal.map((e) => e.marks ?? ''));
  return { journal: data.life.journal.map((e) => openMarks(e, read)), locked: marksLocked(data.life.journal, read) };
}

/**
 * Draws its content only when the given texts are open, so a form never starts with an empty field in place of a
 * text that is still being decrypted (and never saves that emptiness over it).
 */
export function OpenGate({ texts, children }: { texts: string[]; children: ReactNode }) {
  const { t } = useStore().i18n;
  return useOpenTexts(texts) ? children : <p className="muted" role="status">{t('vault.opening')}</p>;
}

/** The unlock form. It says plainly what is encrypted and what is not. */
export function Unlock() {
  const { i18n } = useStore();
  const { t } = i18n;
  const { unlock } = useVault();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  return (
    <section className="panel unlock" aria-label={t('vault.lockedTitle')}>
      <h2>{t('vault.lockedTitle')}</h2>
      <p className="muted">{t('vault.lockedText')}</p>
      <form
        className="form-row"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const ok = await unlock(password);
          setBusy(false);
          setWrong(!ok);
          if (ok) setPassword('');
        }}
      >
        <Field label={t('vault.password')}>{(id) => <input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <div className="actions align-end"><button type="submit" className="button primary" disabled={!password || busy}>{busy ? t('vault.opening') : t('vault.unlock')}</button></div>
      </form>
      {wrong && <p className="notice error" role="alert">{t('vault.wrong')}</p>}
    </section>
  );
}

/** Shows its content only while the protection is off or unlocked. */
export function Protected({ children }: { children: ReactNode }) {
  const { on, unlocked } = useVault();
  return on && !unlocked ? <Unlock /> : children;
}

/**
 * Keeps the protection whole: a text that arrived unencrypted while the protection is on (an edit made on another
 * device at the same time as the protection was switched on there) is encrypted as soon as this device is unlocked.
 */
export function VaultKeeper() {
  const { data, dispatch } = useStore();
  const { unlocked } = useVault();
  const vault = data.vault;
  const texts = protectedOf(data);
  const plainLeft = vault !== null && unlocked && hasPlainText(texts);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when unencrypted texts appear under an unlocked protection
  useEffect(() => {
    const key = currentKey(vault);
    if (!plainLeft || !key || !vault) return;
    void pairsFor(texts, (text) => sealText(key, text), (text) => !isSealed(text)).then((pairs) => {
      dispatch({ type: 'vault/apply', vault, pairs });
      // The same texts may sit in copies kept on this device (before a sync merge, the daily copy): those get encrypted too.
      void import('../storage/vaultCopies').then((m) => m.sealStoredCopies(key, vault));
    });
  }, [plainLeft]);
  return null;
}
