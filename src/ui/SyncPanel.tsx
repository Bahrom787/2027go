import { useEffect, useState } from 'react';
import type { Conflict } from '../domain/merge';
import type { AppData } from '../domain/types';
import type { Key } from '../i18n';
import type { RevisionInfo } from '../integrations/syncApi';
import { useStore } from '../state/store';
import { eraseRemote, forgetOldVersions, joinSync, listSnapshots, listVersions, readSnapshot, readVersion, resolveSync, restoreState, SNAPSHOTS_KEPT, startSync, stopSync, syncNow, type SyncProblem } from '../storage/syncEngine';
import { PASSPHRASE_MIN, showVaultId } from '../storage/syncCrypto';
import { Field } from './controls';
import { useSyncHost, useSyncStatus } from './useSync';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const brief = (v: unknown): string => {
  if (v === undefined || v === null || v === '') return '—';
  const text = typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v);
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
};
const nameOf = (v: unknown): string => {
  if (!isRec(v)) return '';
  for (const key of ['title', 'name', 'text', 'front', 'label']) if (typeof v[key] === 'string' && v[key]) return String(v[key]).slice(0, 80);
  return '';
};
const PLACES = ['tasks', 'goals', 'events', 'templates', 'holidays', 'reviews', 'settings', 'kb', 'study', 'life', 'dev', 'admission', 'karate', 'spirit', 'ai', 'monthPlans', 'dayModes', 'profile'];

/** What the person is shown for one conflict: where it is, which record, and the two versions of what differs. */
function ConflictRow({ conflict, choice, onChoose, index }: { conflict: Conflict; choice: 'mine' | 'theirs'; onChoose: (c: 'mine' | 'theirs') => void; index: number }) {
  const { t } = useStore().i18n;
  const top = conflict.path.split('.')[0] ?? '';
  const place = PLACES.includes(top) ? t(`sync.place.${top}` as Key) : conflict.path;
  const name = nameOf(conflict.mine) || nameOf(conflict.theirs);
  const side = (value: unknown) => (value === null ? t('sync.deleted') : conflict.fields.length > 0 && isRec(value) ? conflict.fields.map((f) => `${f}: ${brief(value[f])}`).join('; ') : brief(value));
  return (
    <li>
      <fieldset className="field">
        <legend>{name ? t('sync.conflictOf', { place, name }) : place}</legend>
        <label className="inline-check">
          <input type="radio" name={`conflict-${index}`} checked={choice === 'mine'} onChange={() => onChoose('mine')} />
          <span>{t('sync.keepMine', { value: side(conflict.mine) })}</span>
        </label>
        <label className="inline-check">
          <input type="radio" name={`conflict-${index}`} checked={choice === 'theirs'} onChange={() => onChoose('theirs')} />
          <span>{t('sync.takeTheirs', { value: side(conflict.theirs) })}</span>
        </label>
      </fieldset>
    </li>
  );
}

const problemKey = (problem: SyncProblem): Key => `sync.err.${problem}` as Key;

/** Synchronisation between devices: off until the person sets it up; everything works without it. */
export function SyncPanel() {
  const { i18n, data } = useStore();
  const { t } = i18n;
  const host = useSyncHost();
  const status = useSyncStatus();
  const [form, setForm] = useState<'create' | 'join' | null>(null);
  const [fields, setFields] = useState({ device: '', pass: '', again: '', code: '', setup: '' });
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [choices, setChoices] = useState<('mine' | 'theirs')[]>([]);
  const [showCode, setShowCode] = useState(false);
  const [versions, setVersions] = useState<RevisionInfo[] | null>(null);
  const [snapshots, setSnapshots] = useState<string[] | null>(null);
  const [preview, setPreview] = useState<{ label: string; data: AppData } | null>(null);
  const [confirm, setConfirm] = useState<'stop' | 'erase' | 'prune' | null>(null);
  useEffect(() => setChoices(status.conflicts.map(() => 'mine')), [status.conflicts]);
  const when = (iso: string | number) => new Intl.DateTimeFormat(i18n.locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: data.settings.timeFormat === '12', timeZone: data.settings.timeZone }).format(new Date(iso));
  const say = (problem: SyncProblem | null, ok: Key) => setSaid(problem ? { text: t(problemKey(problem)), tone: 'error' } : { text: t(ok), tone: 'ok' });
  const run = async (work: () => Promise<{ kind: string; problem?: SyncProblem }>, ok: Key = 'sync.done') => {
    setBusy(true);
    setSaid(null);
    const result = await work();
    setBusy(false);
    if (result.kind === 'conflicts') setSaid(null);
    else say(result.kind === 'failed' ? (result.problem ?? 'server') : null, ok);
    return result.kind !== 'failed';
  };
  const submit = async () => {
    if (fields.pass.length < PASSPHRASE_MIN) return setSaid({ text: t('sync.err.short-passphrase', { n: PASSPHRASE_MIN }), tone: 'error' });
    if (form === 'create' && fields.pass !== fields.again) return setSaid({ text: t('bk.passDiffer'), tone: 'error' });
    const device = fields.device.trim() || t('sync.deviceDefault');
    const ok = await run(() => (form === 'create' ? startSync(host, fields.pass, fields.setup.trim(), device) : joinSync(host, fields.code, fields.pass, device)), 'sync.connected');
    if (ok) {
      setFields({ device: '', pass: '', again: '', code: '', setup: '' });
      setForm(null);
    }
  };
  const open = async (label: string, load: () => Promise<AppData | null>) => {
    setBusy(true);
    try {
      const found = await load();
      setPreview(found ? { label, data: found } : null);
      if (!found) setSaid({ text: t('sync.err.server'), tone: 'error' });
    } catch {
      setSaid({ text: t('sync.err.server'), tone: 'error' });
    }
    setBusy(false);
  };

  return (
    <section className="panel" aria-labelledby="sync-title">
      <h2 id="sync-title">{t('sync.title')}</h2>
      <p className="hint">{t('sync.intro')}</p>
      {status.state === 'off' ? (
        <>
          {form === null && (
            <div className="actions">
              <button type="button" className="button wrap" onClick={() => { setForm('create'); setSaid(null); }}>{t('sync.create')}</button>
              <button type="button" className="button wrap" onClick={() => { setForm('join'); setSaid(null); }}>{t('sync.join')}</button>
            </div>
          )}
          {form !== null && (
            <form className="stack sub-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
              <h3>{t(form === 'create' ? 'sync.create' : 'sync.join')}</h3>
              <Field label={t('sync.device')} hint={t('sync.deviceHint')}>{(id) => <input id={id} value={fields.device} maxLength={40} onChange={(e) => setFields({ ...fields, device: e.target.value })} />}</Field>
              {form === 'join' && <Field label={t('sync.code')} hint={t('sync.codeHint')}>{(id) => <input id={id} value={fields.code} autoComplete="off" spellCheck={false} onChange={(e) => setFields({ ...fields, code: e.target.value })} />}</Field>}
              <Field label={t('sync.pass')} hint={t(form === 'create' ? 'sync.passHint' : 'sync.passJoinHint', { n: PASSPHRASE_MIN })}>{(id) => <input id={id} type="password" autoComplete={form === 'create' ? 'new-password' : 'off'} value={fields.pass} onChange={(e) => setFields({ ...fields, pass: e.target.value })} />}</Field>
              {form === 'create' && <Field label={t('sync.passAgain')}>{(id) => <input id={id} type="password" autoComplete="new-password" value={fields.again} onChange={(e) => setFields({ ...fields, again: e.target.value })} />}</Field>}
              {form === 'create' && <Field label={t('sync.setup')} hint={t('sync.setupHint')}>{(id) => <input id={id} type="password" autoComplete="off" value={fields.setup} onChange={(e) => setFields({ ...fields, setup: e.target.value })} />}</Field>}
              <div className="actions">
                <button type="submit" className="button primary wrap" disabled={busy}>{t(form === 'create' ? 'sync.createGo' : 'sync.joinGo')}</button>
                <button type="button" className="button" onClick={() => { setForm(null); setSaid(null); }}>{t('common.cancel')}</button>
              </div>
              {busy && <p className="muted" role="status">{t('sync.working')}</p>}
            </form>
          )}
        </>
      ) : (
        <>
          <ul className="facts">
            <li><span className="muted">{t('sync.state')}</span><span>{t(`sync.state.${status.state}` as Key)}{status.state === 'failed' && status.problem ? ` ${t(problemKey(status.problem))}` : ''}</span></li>
            <li><span className="muted">{t('sync.device')}</span><span>{status.deviceName || '—'}</span></li>
            <li><span className="muted">{t('sync.last')}</span><span>{status.lastSyncAt ? when(status.lastSyncAt) : t('sync.never')}</span></li>
            <li><span className="muted">{t('sync.unsent')}</span><span>{status.unsent > 0 ? t('sync.unsentN', { n: status.unsent }) : t('sync.unsentNone')}</span></li>
          </ul>
          {status.state === 'conflicts' && (
            <section className="confirm" aria-label={t('sync.conflicts')}>
              <h3>{t('sync.conflicts')}</h3>
              <p className="hint">{t('sync.conflictsHint')}</p>
              <ul className="stack">
                {status.conflicts.map((c, i) => <ConflictRow key={`${c.path}/${c.id}/${i}`} conflict={c} index={i} choice={choices[i] ?? 'mine'} onChoose={(choice) => setChoices(status.conflicts.map((_, n) => (n === i ? choice : (choices[n] ?? 'mine'))))} />)}
              </ul>
              <div className="actions">
                <button type="button" className="button small wrap" onClick={() => setChoices(status.conflicts.map(() => 'mine'))}>{t('sync.allMine')}</button>
                <button type="button" className="button small wrap" onClick={() => setChoices(status.conflicts.map(() => 'theirs'))}>{t('sync.allTheirs')}</button>
                <button type="button" className="button primary wrap" disabled={busy} onClick={() => void run(() => resolveSync(host, choices))}>{t('sync.apply', { n: status.conflicts.length })}</button>
              </div>
            </section>
          )}
          <div className="actions">
            <button type="button" className="button wrap" disabled={busy || status.state === 'working' || status.state === 'conflicts'} onClick={() => void run(() => syncNow(host))}>{t('sync.now')}</button>
            <button type="button" className="button small wrap" aria-expanded={showCode} onClick={() => setShowCode(!showCode)}>{t('sync.showCode')}</button>
            <button type="button" className="button small wrap" disabled={busy} onClick={() => void listVersions(host).then(setVersions, () => setSaid({ text: t('sync.err.offline'), tone: 'error' }))}>{t('sync.versions')}</button>
            <button type="button" className="button small wrap" onClick={() => void listSnapshots().then(setSnapshots)}>{t('sync.snapshots')}</button>
            <button type="button" className="button small wrap" onClick={() => setConfirm('stop')}>{t('sync.stop')}</button>
            <button type="button" className="button small wrap" onClick={() => setConfirm('erase')}>{t('sync.erase')}</button>
          </div>
          {showCode && (
            <div className="stack sub-form">
              <p><strong>{t('sync.code')}:</strong> <code className="sync-code">{showVaultId(status.vaultId)}</code></p>
              <p className="hint">{t('sync.codeShare')}</p>
            </div>
          )}
          {versions && (
            <div className="stack sub-form">
              <h3>{t('sync.versions')}</h3>
              {versions.length === 0 ? <p className="muted">{t('sync.noVersions')}</p> : (
                <ul className="rows">
                  {versions.map((v) => (
                    <li key={v.rev} className="row-line">
                      <span>{t('sync.versionLine', { rev: v.rev, date: when(v.savedAt), kb: Math.max(1, Math.round(v.size / 1024)) })}</span>
                      <button type="button" className="button small" disabled={busy} aria-label={t('sync.viewOf', { rev: v.rev })} onClick={() => void open(t('sync.versionLabel', { rev: v.rev, date: when(v.savedAt) }), () => readVersion(host, v.rev))}>{t('sync.view')}</button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="hint">{t('sync.versionsHint')}</p>
              {versions.length > 1 && <button type="button" className="button small wrap" disabled={busy} onClick={() => setConfirm('prune')}>{t('sync.prune')}</button>}
            </div>
          )}
          {snapshots && (
            <div className="stack sub-form">
              <h3>{t('sync.snapshots')}</h3>
              {snapshots.length === 0 ? <p className="muted">{t('sync.noSnapshots')}</p> : (
                <ul className="rows">
                  {snapshots.map((at) => (
                    <li key={at} className="row-line">
                      <span>{when(at)}</span>
                      <button type="button" className="button small" aria-label={t('sync.viewSnapshot', { date: when(at) })} onClick={() => void open(t('sync.snapshotLabel', { date: when(at) }), () => readSnapshot(at))}>{t('sync.view')}</button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="hint">{t('sync.snapshotsHint', { n: SNAPSHOTS_KEPT })}</p>
            </div>
          )}
          {preview && (
            <div className="confirm" role="alert">
              <p><strong>{preview.label}</strong></p>
              <p>{t('sync.previewCounts', { goals: preview.data.goals.length, tasks: preview.data.tasks.length, notes: preview.data.kb.notes.length, now: data.tasks.length })}</p>
              <p className="hint">{t('sync.restoreHint')}</p>
              <div className="actions">
                <button type="button" className="button" onClick={() => setPreview(null)}>{t('common.cancel')}</button>
                <button type="button" className="button primary wrap" disabled={busy} onClick={() => { const chosen = preview.data; setPreview(null); void run(() => restoreState(host, chosen), 'sync.restored'); }}>{t('sync.restore')}</button>
              </div>
            </div>
          )}
          {confirm && (
            <div className="confirm" role="alert">
              <p>{t(confirm === 'stop' ? 'sync.stopConfirm' : confirm === 'prune' ? 'sync.pruneConfirm' : 'sync.eraseConfirm')}</p>
              <div className="actions">
                <button type="button" className="button" onClick={() => setConfirm(null)}>{t('common.cancel')}</button>
                <button type="button" className="button danger wrap" onClick={() => { const what = confirm; setConfirm(null); setVersions(null); setShowCode(false); void (what === 'stop' ? stopSync().then(() => say(null, 'sync.stopped')) : what === 'prune' ? forgetOldVersions(host).then((problem) => say(problem, 'sync.pruned')) : eraseRemote(host).then((problem) => say(problem, 'sync.erased'))); }}>{t(confirm === 'stop' ? 'sync.stopYes' : confirm === 'prune' ? 'sync.pruneYes' : 'sync.eraseYes')}</button>
              </div>
            </div>
          )}
        </>
      )}
      {said && <p className={said.tone === 'ok' ? 'notice' : 'notice error'} role="status">{said.text}</p>}
      <ul className="hint-list">
        <li>{t('sync.rule.e2e')}</li>
        <li>{t('sync.rule.merge')}</li>
        <li>{t('sync.rule.offline')}</li>
        <li>{t('sync.rule.files')}</li>
      </ul>
    </section>
  );
}
