import { useEffect, useState } from 'react';
import { isGithubUser } from '../domain/dev';
import { checkToken } from '../integrations/github';
import { clearGithub, clearToken, loadToken, saveToken } from '../integrations/githubStore';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { Field } from './controls';
import { ghErrorKey } from './GithubPanel';

/** GitHub, off until switched on here. The token stays on this device and is never part of a backup file. */
export function IntegrationSettings() {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const { enabled, user } = data.dev.github;
  const [name, setName] = useState(user);
  const [token, setToken] = useState('');
  const [hasToken, setHasToken] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void loadToken().then((stored) => live && setHasToken(stored !== ''));
    return () => {
      live = false;
    };
  }, []);
  const say = (key: Key, tone: 'ok' | 'error' = 'ok', vars?: Record<string, string | number>) => setMessage({ text: t(key, vars), tone });
  const switchOn = (on: boolean) => {
    if (on && !isGithubUser(name.trim())) return say('int.errUser', 'error');
    dispatch({ type: 'dev/github', patch: { enabled: on, user: name.trim() } });
    say(on ? 'int.on' : 'int.off');
  };
  const keepToken = async () => {
    const clean = token.trim();
    if (!/^[A-Za-z0-9_]{20,255}$/.test(clean)) return say('int.errToken', 'error');
    setBusy(true);
    try {
      // The token is tried once, to say whose it is; only then is it kept.
      const { login } = await checkToken({ enabled: true, token: clean });
      await saveToken(clean);
      setHasToken(true);
      setToken('');
      say('int.tokenOk', 'ok', { login });
    } catch (problem) {
      say(ghErrorKey(problem), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel">
      <h2>{t('int.title')}</h2>
      <p>{t('int.intro')}</p>
      <h3>GitHub</h3>
      <Field label={t('int.user')} hint={t('int.userHint')}>{(id) => <input id={id} value={name} maxLength={40} autoComplete="off" onChange={(e) => setName(e.target.value)} />}</Field>
      <label className="toggle">
        <input type="checkbox" checked={enabled} onChange={(e) => switchOn(e.target.checked)} />
        <span>{t('int.enable')}</span>
      </label>
      <p className="hint">{t('int.what')}</p>
      <form className="stack" onSubmit={(event) => { event.preventDefault(); void keepToken(); }}>
        <Field label={t('int.token')} hint={t(hasToken ? 'int.tokenKept' : 'int.tokenHint')}>
          {(id) => <input id={id} type="password" value={token} maxLength={255} autoComplete="off" spellCheck={false} onChange={(e) => setToken(e.target.value)} />}
        </Field>
        <div className="actions">
          <button type="submit" className="button" disabled={busy || token.trim() === ''}>{t(busy ? 'gh.loading' : 'int.tokenSave')}</button>
        </div>
      </form>
      <div className="actions">
        {hasToken && (
          <button type="button" className="button" onClick={() => void clearToken().then(() => { setHasToken(false); say('int.tokenGone'); })}>{t('int.tokenRemove')}</button>
        )}
        <button type="button" className="button wrap" onClick={() => void clearGithub().then(() => { setHasToken(false); say('int.cleared'); })}>{t('int.clear')}</button>
      </div>
      {message && <p className={message.tone === 'error' ? 'notice error' : 'notice'} role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</p>}
      <ul className="hint-list">
        <li>{t('int.rule.read')}</li>
        <li>{t('int.rule.scope')}</li>
        <li>{t('int.rule.store')}</li>
        <li>{t('int.rule.public')}</li>
      </ul>
    </section>
  );
}
