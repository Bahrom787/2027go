import { useEffect, useState } from 'react';
import { AI_PARTS, DEFAULT_HOTKEY, hotkeyOf, SENSITIVE_PARTS } from '../domain/aiBase';
import { newId } from '../domain/defaults';
import type { AiPart, AiProvider, AiProviderKind } from '../domain/types';
import type { Key } from '../i18n';
import { AiError, allowedHosts, apiBase, checkBaseUrl, DEFAULT_BASE_URLS, isLocal, KEY_REQUIRED, listModels, PROVIDER_KINDS } from '../integrations/ai';
import { clearKeys, loadKeys, saveKey } from '../integrations/aiStore';
import { useStore } from '../state/store';
import { aiErrorKey } from './AiPanel';
import { Field } from './controls';

const KEY_SHAPE = /^[\x21-\x7e]{8,400}$/;

function ProviderCard({ provider, hasKey, onKey }: { provider: AiProvider; hasKey: boolean; onKey: () => void }) {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const [url, setUrl] = useState(provider.baseUrl);
  const [key, setKey] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [status, setStatus] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [busy, setBusy] = useState(false);
  const save = (patch: Partial<AiProvider>) => dispatch({ type: 'ai/provider', provider: { ...provider, ...patch } });
  let outside = true;
  let urlError = '';
  try {
    outside = !isLocal(checkBaseUrl(url));
  } catch (error) {
    urlError = error instanceof AiError && error.kind === 'blocked' ? t('ai.err.blocked') : t('ai.err.address');
  }
  const saveUrl = () => {
    if (urlError || url.trim() === provider.baseUrl) return;
    // A new address is a new place for the data to go: the earlier agreement does not carry over.
    save({ baseUrl: url.trim(), consent: false });
    setModels([]);
    setStatus(null);
  };
  const storeKey = async () => {
    if (!KEY_SHAPE.test(key.trim())) return setStatus({ text: t('ai.keyBad'), tone: 'error' });
    await saveKey(provider.id, key.trim());
    setKey('');
    onKey();
    setStatus({ text: t('ai.keySaved'), tone: 'ok' });
  };
  const check = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const keys = await loadKeys();
      const found = await listModels({ enabled: data.ai.enabled, provider, key: keys[provider.id] ?? '' });
      setModels(found);
      setStatus({ text: t('ai.connected', { n: found.length }), tone: 'ok' });
      if (!provider.model && found[0]) save({ model: found[0] });
    } catch (error) {
      const failure = error instanceof AiError ? error : new AiError('network');
      setStatus({ text: `${t(aiErrorKey(failure.kind))}${failure.kind === 'network' && !outside ? ` ${t('ai.err.networkLocal')}` : ''}${failure.detail && failure.kind !== 'blocked' ? ` ${failure.detail}` : ''}`, tone: 'error' });
    }
    setBusy(false);
  };
  const num = (value: string, min: number, max: number): number | null => {
    const n = Number(value);
    return value.trim() !== '' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
  };
  const active = data.ai.activeId === provider.id;
  return (
    <li className="goal">
      <div className="goal-head">
        <div>
          <h3>{provider.name}</h3>
          <p className="muted">{t(`ai.kind.${provider.kind}` as Key)} · {t(outside ? 'ai.outside' : 'ai.local')}{active ? ` · ${t('ai.active')}` : ''}</p>
        </div>
        {!active && <button type="button" className="button small wrap" aria-label={t('ai.useOf', { name: provider.name })} onClick={() => dispatch({ type: 'ai/settings', patch: { activeId: provider.id } })}>{t('ai.use')}</button>}
      </div>
      <Field label={t('ai.name')}>{(id) => <input id={id} value={provider.name} maxLength={60} onChange={(e) => save({ name: e.target.value })} />}</Field>
      <Field label={t('ai.baseUrl')} hint={t(`ai.urlHint.${provider.kind}` as Key)}>{(id) => <input id={id} value={url} maxLength={300} inputMode="url" autoComplete="off" onChange={(e) => setUrl(e.target.value)} onBlur={saveUrl} />}</Field>
      {urlError && <p className="notice error" role="alert">{urlError}</p>}
      {!urlError && (
        <p className="hint">{t('ai.apiAt', { url: (() => { try { return apiBase(provider.kind, url); } catch { return url; } })() })}</p>
      )}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void storeKey(); }}>
        <Field label={t('ai.key')} hint={t(hasKey ? 'ai.keyHas' : KEY_REQUIRED[provider.kind] ? 'ai.keyNeeded' : 'ai.keyOptional')}>{(id) => <input id={id} type="password" autoComplete="off" value={key} maxLength={400} onChange={(e) => setKey(e.target.value)} />}</Field>
        <div className="actions">
          <button type="submit" className="button small wrap" disabled={key.trim() === ''}>{t('ai.keySave')}</button>
          {hasKey && <button type="button" className="button small wrap" onClick={() => void saveKey(provider.id, '').then(onKey)}>{t('ai.keyRemove')}</button>}
        </div>
      </form>
      <p className="hint">{t('ai.keyWarn')}</p>
      <div className="actions">
        <button type="button" className="button small wrap" disabled={busy || urlError !== ''} onClick={() => { saveUrl(); void check(); }}>{t('ai.check')}</button>
        {status && <span className={status.tone === 'ok' ? 'muted' : 'error'} role="status">{status.text}</span>}
      </div>
      <Field label={t('ai.model')} hint={t('ai.modelHint')}>{(id) => (<><input id={id} list={`${id}-models`} value={provider.model} maxLength={200} autoComplete="off" onChange={(e) => save({ model: e.target.value })} /><datalist id={`${id}-models`}>{models.map((m) => <option key={m} value={m} />)}</datalist></>)}</Field>
      <div className="plan-form">
        <Field label={t('ai.temperature')} hint={t('ai.optional')}>{(id) => <input id={id} type="number" min={0} max={2} step={0.1} value={provider.temperature ?? ''} onChange={(e) => save({ temperature: num(e.target.value, 0, 2) })} />}</Field>
        <Field label={t('ai.maxTokens')} hint={t('ai.optional')}>{(id) => <input id={id} type="number" min={16} max={32000} step={16} value={provider.maxTokens ?? ''} onChange={(e) => { const n = num(e.target.value, 16, 32000); save({ maxTokens: n === null ? null : Math.round(n) }); }} />}</Field>
        <Field label={t('ai.timeout')}>{(id) => <input id={id} type="number" min={5} max={600} step={5} value={provider.timeoutSec} onChange={(e) => save({ timeoutSec: Math.round(num(e.target.value, 5, 600) ?? 60) })} />}</Field>
      </div>
      <label className="inline-check">
        <input type="checkbox" checked={provider.stream} onChange={(e) => save({ stream: e.target.checked })} />
        <span>{t('ai.stream')}</span>
      </label>
      {outside && !urlError && (
        <div className="notice warn">
          <div>
            <label className="inline-check">
              <input type="checkbox" checked={provider.consent} onChange={(e) => save({ consent: e.target.checked })} />
              <span>{t('ai.consent', { name: provider.name })}</span>
            </label>
            <p className="hint">{t('ai.consentHint')}</p>
          </div>
        </div>
      )}
      <div className="actions">
        <button type="button" className="button small wrap" aria-label={t('ai.removeOf', { name: provider.name })} onClick={() => { void saveKey(provider.id, ''); dispatch({ type: 'ai/providerDelete', id: provider.id }); }}>{t('ai.remove')}</button>
      </div>
    </li>
  );
}

/** The assistant is off until it is switched on here; every provider is added and agreed to by the person. */
export function AiSettings() {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const { ai } = data;
  const [kind, setKind] = useState<AiProviderKind>('lmstudio');
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [capture, setCapture] = useState(false);
  const refresh = () => void loadKeys().then(setKeys);
  useEffect(refresh, []);
  const add = () => {
    const provider: AiProvider = { id: newId(), kind, name: t(`ai.kind.${kind}` as Key), baseUrl: DEFAULT_BASE_URLS[kind], model: '', temperature: null, maxTokens: null, timeoutSec: 120, stream: true, consent: false };
    dispatch({ type: 'ai/provider', provider });
    if (!ai.activeId) dispatch({ type: 'ai/settings', patch: { activeId: provider.id } });
  };
  const setPart = (part: AiPart, on: boolean) => dispatch({ type: 'ai/settings', patch: { parts: on ? [...ai.parts, part] : ai.parts.filter((p) => p !== part) } });
  const hosts = allowedHosts().map((h) => h.replace(/^https:\/\//, ''));
  return (
    <section className="panel" aria-labelledby="ai-settings">
      <h2 id="ai-settings">{t('ai.settings')}</h2>
      <p className="hint">{t('ai.intro')}</p>
      <label className="inline-check">
        <input type="checkbox" checked={ai.enabled} onChange={(e) => dispatch({ type: 'ai/settings', patch: { enabled: e.target.checked } })} />
        <span>{t('ai.enable')}</span>
      </label>
      {ai.enabled && (
        <>
          <h3>{t('ai.providers')}</h3>
          <div className="ai-add">
            <Field label={t('ai.addKind')}>{(id) => <select id={id} value={kind} onChange={(e) => setKind(e.target.value as AiProviderKind)}>{PROVIDER_KINDS.map((k) => <option key={k} value={k}>{t(`ai.kind.${k}` as Key)}</option>)}</select>}</Field>
            <div className="actions"><button type="button" className="button wrap" onClick={add}>{t('ai.add')}</button></div>
          </div>
          {ai.providers.length === 0 && <p className="muted">{t('ai.noProviders')}</p>}
          <ul className="goals">
            {ai.providers.map((p) => <ProviderCard key={p.id} provider={p} hasKey={Boolean(keys[p.id])} onKey={refresh} />)}
          </ul>
          <p className="hint">{t('ai.hosts', { hosts: hosts.join(', ') })}</p>

          <h3>{t('ai.sharing')}</h3>
          <p className="hint">{t('ai.sharingHint')}</p>
          <div className="sections-list">
            {AI_PARTS.map((part) => (
              <label key={part} className="inline-check">
                <input type="checkbox" checked={ai.parts.includes(part)} onChange={(e) => setPart(part, e.target.checked)} />
                <span>{t(`ai.part.${part}` as Key)}{SENSITIVE_PARTS.includes(part) ? ` — ${t('ai.private')}` : ''}</span>
              </label>
            ))}
          </div>
          <div className="notice warn">
            <div>
              <label className="inline-check">
                <input type="checkbox" checked={ai.sensitiveConsent} onChange={(e) => dispatch({ type: 'ai/settings', patch: { sensitiveConsent: e.target.checked } })} />
                <span>{t('ai.sensitiveConsent')}</span>
              </label>
              <p className="hint">{t('ai.sensitiveHint')}</p>
            </div>
          </div>

          <h3>{t('ai.hotkey')}</h3>
          <div className="actions">
            <button type="button" className="button small wrap" aria-label={capture ? undefined : t('ai.hotkeySet', { keys: ai.hotkey })} onClick={() => setCapture(true)} onKeyDown={(e) => {
              if (!capture) return;
              // The combination being chosen must not also act as the shortcut it is about to become.
              e.stopPropagation();
              const combo = hotkeyOf(e);
              if (e.key === 'Escape') return setCapture(false);
              if (!combo) return;
              e.preventDefault();
              dispatch({ type: 'ai/settings', patch: { hotkey: combo } });
              setCapture(false);
            }} onBlur={() => setCapture(false)}>{capture ? t('ai.hotkeyPress') : ai.hotkey}</button>
            {ai.hotkey !== DEFAULT_HOTKEY && <button type="button" className="button small wrap" onClick={() => dispatch({ type: 'ai/settings', patch: { hotkey: DEFAULT_HOTKEY } })}>{t('ai.hotkeyReset')}</button>}
          </div>
          <p className="hint">{t('ai.hotkeyHint')}</p>

          <div className="actions">
            <button type="button" className="button small wrap" onClick={() => dispatch({ type: 'ai/chatsClear' })} disabled={ai.chats.length === 0}>{t('ai.clearChats', { n: ai.chats.length })}</button>
            <button type="button" className="button small wrap" onClick={() => void clearKeys().then(refresh)} disabled={Object.keys(keys).length === 0}>{t('ai.clearKeys')}</button>
          </div>
        </>
      )}
      <ul className="hint-list">
        <li>{t('ai.rule.off')}</li>
        <li>{t('ai.rule.confirm')}</li>
        <li>{t('ai.rule.local')}</li>
        <li>{t('ai.rule.outside')}</li>
        <li>{t('ai.rule.not')}</li>
      </ul>
    </section>
  );
}
