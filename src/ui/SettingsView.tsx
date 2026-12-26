// This section loads on demand and brings the Russian texts of such sections with it.
import '../i18n/ru.more';
import { useRef, useState, useEffect } from 'react';
import { DAILY_LIMIT_MAX, DAILY_LIMIT_MIN } from '../domain/defaults';
import { clampToYear, isInYear, isTimeZone, isValidISO, todayISO, YEAR_END, YEAR_START } from '../domain/dates';
import { newId } from '../domain/defaults';
import type { Accent, AppData, Holiday } from '../domain/types';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { fromICS, toICS } from '../domain/ics';
import { isTime } from '../domain/time';
import { files } from '../storage/db';
import { AiSettings } from './AiSettings';
import { AppPanel } from './AppPanel';
import { SyncPanel } from './SyncPanel';
import { afterRestore, stopSync } from '../storage/syncEngine';
import { AutoBackupPanel } from './AutoBackupPanel';
import { clearKeys } from '../integrations/aiStore';
import { disableAuto } from '../storage/autobackup';
import { download, downloadBlob } from './download';
import { buildFullBackup, openBackup, restoreFiles, type BackupFile } from '../storage/archive';
import { canEncrypt, encryptFile, PASSWORD_MIN } from '../storage/crypto';
import { readSnapshot, type Snapshot } from '../storage/db';
import { exportData } from '../storage/storage';
import { collectTexts, restoreTexts } from '../storage/texts';
import { clearGithub } from '../integrations/githubStore';
import { askToPersist, noteBackup, storagePersisted, useBackupAge } from './backup';
import { IntegrationSettings } from './IntegrationSettings';
import { Field, Segmented, WeekdayPicker } from './controls';
import { Modal } from './Modal';
import { Icon } from './Icon';
import { ProfileForm, WeekSummary } from './ProfileForm';

const ACCENTS: readonly Accent[] = ['ultramarine', 'emerald', 'plum', 'amber', 'rose', 'graphite'];

const SECTION_GROUPS: { title: Key; ids: string[] }[] = [
  { title: 'sec.views', ids: ['calendar', 'tasks', 'goals', 'study', 'life', 'dev', 'kb', 'tools'] },
  { title: 'nav.study', ids: ['study.sat', 'study.ielts', 'study.subjects', 'study.admission'] },
  { title: 'nav.life', ids: ['life.habits', 'life.feeling', 'life.sleep', 'life.load', 'life.notes', 'life.karate', 'life.spirit'] },
  { title: 'nav.dev', ids: ['dev.projects', 'dev.skills', 'dev.grants', 'dev.portfolio'] },
  { title: 'nav.kb', ids: ['kb.library', 'kb.notes', 'kb.cards', 'kb.quotes'] },
  { title: 'nav.tools', ids: ['tools.dump', 'tools.diary', 'tools.decisions', 'tools.timeline', 'tools.achievements', 'tools.capsules', 'tools.vision', 'tools.whatif', 'tools.shopping'] },
];
const sectionLabel = (id: string): Key => (id.startsWith('tools.') ? (`tools.tab.${id.slice(6)}` as Key) : id.startsWith('kb.') ? `kb.tab.${id.slice(3)}` : id.startsWith('dev.') ? `dev.tab.${id.slice(4)}` : id.startsWith('study.') ? `st.tab.${id.slice(6)}` : id.startsWith('life.') ? `life.tab.${id.slice(5)}` : `nav.${id}`) as Key;

export function SettingsView() {
  const { data, dispatch, today, now, i18n } = useStore();
  const { t } = i18n;
  const { settings } = data;
  const [limit, setLimit] = useState(String(settings.dailyLimitMinutes));
  const [reserve, setReserve] = useState(String(settings.reserveMinutes));
  const [weekly, setWeekly] = useState(String(settings.weeklyLimitMinutes));
  const [holidays, setHolidays] = useState<Holiday[]>(data.holidays);
  const [editProfile, setEditProfile] = useState(false);
  const zones = [...new Set(['Asia/Tashkent', settings.timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone, ...Intl.supportedValuesOf('timeZone')])].filter(isTimeZone);
  const [pendingImport, setPendingImport] = useState<AppData | null>(null);
  const [pendingTexts, setPendingTexts] = useState<Record<string, string>>({});
  const [pendingFiles, setPendingFiles] = useState<{ files: BackupFile[]; full: boolean }>({ files: [], full: false });
  /** A sealed backup waiting for its password. */
  const [locked, setLocked] = useState<File | null>(null);
  const [openWith, setOpenWith] = useState('');
  const [protect, setProtect] = useState(false);
  const [pass, setPass] = useState({ first: '', second: '' });
  const [busy, setBusy] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  useEffect(() => {
    void readSnapshot().then(setSnapshot);
  }, []);
  const [confirmErase, setConfirmErase] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const icsInput = useRef<HTMLInputElement>(null);

  const changeLimit = (value: string) => {
    setLimit(value);
    const n = Number(value);
    if (Number.isInteger(n) && n >= DAILY_LIMIT_MIN && n <= DAILY_LIMIT_MAX) {
      dispatch({ type: 'settings/update', patch: { dailyLimitMinutes: n } });
    }
  };

  const changeReserve = (value: string) => {
    setReserve(value);
    const n = Number(value);
    if (Number.isInteger(n) && n >= 0 && n <= 600) dispatch({ type: 'settings/update', patch: { reserveMinutes: n } });
  };

  const changeWeekly = (value: string) => {
    setWeekly(value);
    const n = Number(value);
    if (Number.isInteger(n) && n >= 60 && n <= 5040) dispatch({ type: 'settings/update', patch: { weeklyLimitMinutes: n } });
  };

  // Holiday rows are edited freely; only complete, valid rows reach the plan.
  const changeHolidays = (next: Holiday[]) => {
    setHolidays(next);
    const inYear = (value: string) => isValidISO(value) && isInYear(value);
    dispatch({ type: 'holidays/set', holidays: next.filter((h) => inYear(h.from) && inYear(h.to) && h.from <= h.to) });
  };

  const backup = useBackupAge(now);
  const [kept, setKept] = useState<boolean | null>(null);
  useEffect(() => {
    void storagePersisted().then(setKept);
  }, []);
  const saveCopy = async (kind: 'records' | 'full') => {
    setMessage(null);
    if (protect) {
      if (pass.first.length < PASSWORD_MIN) return setMessage({ text: t('bk.passShort', { n: PASSWORD_MIN }), tone: 'error' });
      if (pass.first !== pass.second) return setMessage({ text: t('bk.passDiffer'), tone: 'error' });
    }
    setBusy(true);
    try {
      const day = todayISO(new Date(), settings.timeZone);
      let blob: Blob;
      let missing = 0;
      if (kind === 'full') {
        const full = await buildFullBackup(data, new Date());
        blob = full.blob;
        missing = full.missing;
      } else blob = new Blob([exportData(data, new Date(), await collectTexts(data))], { type: 'application/json' });
      const name = kind === 'full' ? `2027-full-backup-${day}` : `2027-backup-${day}`;
      if (protect) downloadBlob(await encryptFile(blob, pass.first), `${name}.2027go`);
      else downloadBlob(blob, `${name}.${kind === 'full' ? 'zip' : 'json'}`);
      await noteBackup(new Date());
      backup.refresh();
      setPass({ first: '', second: '' });
      setMessage(missing > 0 ? { text: t('bk.savedMissing', { n: missing }), tone: 'error' } : { text: t(protect ? 'bk.savedSealed' : 'bk.saved'), tone: 'ok' });
    } catch {
      setMessage({ text: t('bk.saveFailed'), tone: 'error' });
    }
    setBusy(false);
  };
  const saveSnapshot = () => {
    if (!snapshot) return;
    // The copy is wrapped the way a backup file is, so it can be restored like any other backup.
    download(`{"app":"2027go","formatVersion":${snapshot.version},"exportedAt":${JSON.stringify(snapshot.savedAt)},"data":${snapshot.text}}`, 'application/json', `2027-before-update-v${snapshot.version}.json`);
  };
  const saveICS = () => download(toICS(data, settings.timeZone), 'text/calendar', '2027-calendar.ics');
  const readICS = async (file: File | undefined) => {
    if (!file) return;
    const result = fromICS(await file.text(), settings.timeZone, newId);
    if (result.events.length > 0) dispatch({ type: 'events/add', events: result.events });
    setMessage(
      result.events.length + result.skipped === 0
        ? { text: t('settings.icsBad'), tone: 'error' }
        : { text: t('settings.icsDone', { n: result.events.length, skipped: result.skipped }), tone: 'ok' },
    );
    if (icsInput.current) icsInput.current.value = '';
  };
  const setNotify = (patch: Partial<typeof settings.notify>) => dispatch({ type: 'settings/update', patch: { notify: { ...settings.notify, ...patch } } });
  const setSystem = async (on: boolean) => {
    if (on) {
      const allowed = 'Notification' in window && (await Notification.requestPermission()) === 'granted';
      if (!allowed) return setMessage({ text: t('notify.blocked'), tone: 'error' });
    }
    setNotify({ system: on });
  };

  const readFile = async (file: File | undefined, password = '') => {
    if (!file) return;
    setMessage(null);
    setBusy(true);
    try {
      const opened = await openBackup(file, password);
      setPendingTexts(opened.texts);
      setPendingFiles({ files: opened.files, full: opened.full });
      setPendingImport(opened.data);
      setLocked(null);
      setOpenWith('');
    } catch (error) {
      const reason = error instanceof Error ? error.message : '';
      setPendingImport(null);
      if (reason === 'need-password') setLocked(file);
      else setMessage({ text: t(reason === 'wrong-password' ? 'bk.passWrong' : reason === 'unsupported-data' ? 'bk.newer' : 'settings.importBad'), tone: 'error' });
    }
    setBusy(false);
    if (fileInput.current) fileInput.current.value = '';
  };

  return (
    <section className="view settings-view">
      <header className="view-head">
        <h1>{t('settings.title')}</h1>
      </header>

      <section className="panel">
        <Segmented
          label={t('settings.language')}
          value={settings.locale}
          onChange={(locale) => dispatch({ type: 'settings/update', patch: { locale } })}
          options={[
            { value: 'ru', label: 'Русский' },
            { value: 'en', label: 'English' },
          ]}
        />
      </section>

      <section className="panel">
        <h2>{t('settings.look')}</h2>
        <Segmented
          label={t('settings.theme')}
          value={settings.theme}
          onChange={(theme) => dispatch({ type: 'settings/update', patch: { theme } })}
          options={(['system', 'light', 'dark'] as const).map((value) => ({ value, label: t(`settings.theme.${value}`) }))}
        />
        <fieldset className="field">
          <legend>{t('settings.accent')}</legend>
          <div className="swatches">
            {ACCENTS.map((accent) => (
              <label key={accent} className={accent === settings.accent ? 'swatch on' : 'swatch'} data-accent-sample={accent} title={t(`accent.${accent}`)}>
                <input
                  type="radio"
                  name="accent"
                  checked={accent === settings.accent}
                  aria-label={t(`accent.${accent}`)}
                  onChange={() => dispatch({ type: 'settings/update', patch: { accent } })}
                />
              </label>
            ))}
          </div>
        </fieldset>
        <Segmented
          label={t('settings.density')}
          value={settings.density}
          onChange={(density) => dispatch({ type: 'settings/update', patch: { density } })}
          options={(['comfortable', 'compact'] as const).map((value) => ({ value, label: t(`settings.density.${value}`) }))}
        />
        <Segmented
          label={t('settings.textSize')}
          value={settings.textSize}
          onChange={(textSize) => dispatch({ type: 'settings/update', patch: { textSize } })}
          options={(['small', 'medium', 'large'] as const).map((value) => ({ value, label: t(`settings.textSize.${value}`) }))}
        />
        <label className="toggle">
          <input
            type="checkbox"
            checked={settings.reduceMotion}
            onChange={(e) => dispatch({ type: 'settings/update', patch: { reduceMotion: e.target.checked } })}
          />
          <span>{t('settings.reduceMotion')}</span>
        </label>
      </section>

      <section className="panel">
        <h2>{t('settings.profile')}</h2>
        {!data.profile && <p className="muted">{t('settings.profileEmpty')}</p>}
        <WeekSummary data={data} from={clampToYear(today)} />
        <div className="actions">
          <button type="button" className="button" onClick={() => setEditProfile(true)}>
            {t('settings.profileEdit')}
          </button>
        </div>
        <Field label={t('settings.timeZone')} hint={t('settings.timeZoneHint')}>
          {(id) => (
            <select id={id} value={settings.timeZone} onChange={(e) => dispatch({ type: 'settings/update', patch: { timeZone: e.target.value } })}>
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
          )}
        </Field>
      </section>
      {editProfile && (
        <Modal title={t('settings.profile')} onClose={() => setEditProfile(false)}>
          <ProfileForm mode="edit" onDone={() => setEditProfile(false)} />
        </Modal>
      )}

      <section className="panel">
        <h2>{t('settings.load')}</h2>
        <Field label={t('settings.dailyLimit')} hint={t('settings.dailyLimitHint', { time: i18n.duration(settings.dailyLimitMinutes) })}>
          {(id) => (
            <input
              id={id}
              type="number"
              inputMode="numeric"
              className="narrow"
              value={limit}
              min={DAILY_LIMIT_MIN}
              max={DAILY_LIMIT_MAX}
              step={15}
              onChange={(e) => changeLimit(e.target.value)}
            />
          )}
        </Field>
        <Field label={t('settings.reserve')} hint={t('settings.reserveHint')}>
          {(id) => (
            <input id={id} type="number" inputMode="numeric" className="narrow" value={reserve} min={0} max={600} step={15} onChange={(e) => changeReserve(e.target.value)} />
          )}
        </Field>
        <Field label={t('settings.weeklyLimit')} hint={t('settings.weeklyLimitHint', { time: i18n.duration(settings.weeklyLimitMinutes) })}>
          {(id) => (
            <input id={id} type="number" inputMode="numeric" className="narrow" value={weekly} min={60} max={5040} step={30} onChange={(e) => changeWeekly(e.target.value)} />
          )}
        </Field>
        <WeekdayPicker
          label={t('settings.restDays')}
          hint={t('settings.restHint')}
          value={settings.restWeekdays}
          onChange={(restWeekdays) => dispatch({ type: 'settings/update', patch: { restWeekdays } })}
        />
        <p className="hint">{t('settings.replanNote')}</p>
      </section>

      <section className="panel">
        <h2>{t('sec.title')}</h2>
        <p className="hint">{t('sec.hint')}</p>
        {SECTION_GROUPS.map((group) => (
          <fieldset key={group.title} className="field">
            <legend>{t(group.title)}</legend>
            <div className="sections-list">
              {group.ids.map((id) => (
                <label key={id} className="inline-check">
                  <input
                    type="checkbox"
                    checked={!settings.hiddenSections.includes(id)}
                    onChange={(e) => dispatch({ type: 'settings/update', patch: { hiddenSections: e.target.checked ? settings.hiddenSections.filter((x) => x !== id) : [...settings.hiddenSections, id] } })}
                  />
                  <span>{t(sectionLabel(id))}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </section>

      <section className="panel">
        <h2>{t('settings.notify')}</h2>
        {(['tasks', 'events', 'windDown'] as const).map((key) => (
          <label key={key} className="toggle">
            <input type="checkbox" checked={settings.notify[key]} onChange={(e) => setNotify({ [key]: e.target.checked })} />
            <span>{t(`notify.${key}`)}</span>
          </label>
        ))}
        <label className="toggle">
          <input type="checkbox" checked={settings.notify.system} onChange={(e) => void setSystem(e.target.checked)} />
          <span>{t('notify.system')}</span>
        </label>
        <div className="row">
          <Field label={t('notify.quietFrom')}>
            {(id) => <input id={id} type="time" value={settings.notify.quietFrom} onChange={(e) => isTime(e.target.value) && setNotify({ quietFrom: e.target.value })} />}
          </Field>
          <Field label={t('notify.quietTo')}>
            {(id) => <input id={id} type="time" value={settings.notify.quietTo} onChange={(e) => isTime(e.target.value) && setNotify({ quietTo: e.target.value })} />}
          </Field>
        </div>
        <p className="hint">{t('notify.hint')}</p>
      </section>

      <section className="panel">
        <h2>{t('settings.templates')}</h2>
        {data.templates.length === 0 ? (
          <p className="muted">{t('settings.noTemplates')}</p>
        ) : (
          <ul className="checklist">
            {data.templates.map((x) => (
              <li key={x.id}>
                <span>{x.title}</span>
                <span className="muted">{x.items.map((i) => `${i.start} ${i.title}`).join(', ')}</span>
                <span className="spacer" />
                <button type="button" className="icon-button" aria-label={t('month.remove', { text: x.title })} onClick={() => dispatch({ type: 'template/delete', id: x.id })}>
                  <Icon name="close" size={18} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2>{t('settings.holidays')}</h2>
        <p className="muted">{t('settings.holidaysHint')}</p>
        {holidays.map((h) => (
          <div key={h.id} className="holiday-row">
            <input value={h.title} maxLength={60} placeholder={t('settings.hTitle')} aria-label={t('settings.hTitle')} onChange={(e) => changeHolidays(holidays.map((x) => (x.id === h.id ? { ...x, title: e.target.value } : x)))} />
            <input type="date" value={h.from} min={YEAR_START} max={YEAR_END} aria-label={t('settings.hFrom')} onChange={(e) => changeHolidays(holidays.map((x) => (x.id === h.id ? { ...x, from: e.target.value } : x)))} />
            <input type="date" value={h.to} min={YEAR_START} max={YEAR_END} aria-label={t('settings.hTo')} onChange={(e) => changeHolidays(holidays.map((x) => (x.id === h.id ? { ...x, to: e.target.value } : x)))} />
            <button type="button" className="icon-button" aria-label={t('settings.hRemove')} onClick={() => changeHolidays(holidays.filter((x) => x.id !== h.id))}>
              <Icon name="close" size={18} />
            </button>
          </div>
        ))}
        <button type="button" className="button add" onClick={() => changeHolidays([...holidays, { id: newId(), title: '', from: clampToYear(today), to: clampToYear(today) }])}>
          <Icon name="plus" size={18} /> {t('settings.hAdd')}
        </button>
      </section>

      <IntegrationSettings />

      <AiSettings />

      <section className="panel">
        <h2>{t('settings.data')}</h2>
        <p>{t('settings.privacy')}</p>
        <ul className="facts">
          <li><span className="muted">{t('bk.last')}</span><span>{!backup.ready ? '…' : backup.last ? t('bk.lastOn', { date: i18n.date(todayISO(new Date(backup.last), settings.timeZone), { day: 'numeric', month: 'long' }), n: backup.days ?? 0 }) : t('bk.never')}</span></li>
          <li><span className="muted">{t('bk.kept')}</span><span>{kept === null ? t('bk.keptUnknown') : t(kept ? 'bk.keptYes' : 'bk.keptNo')}</span></li>
        </ul>
        {kept === false && (
          <div className="actions">
            <button type="button" className="button small" onClick={() => void askToPersist().then(setKept)}>{t('bk.keep')}</button>
          </div>
        )}
        <p className="hint">{t('bk.hint')}</p>
        <p className="hint">{t('bk.notInside')}</p>
        <div className="actions">
          <button type="button" className="button" disabled={busy} onClick={() => void saveCopy('records')}>
            {t('settings.export')}
          </button>
          <button type="button" className="button" disabled={busy} onClick={() => void saveCopy('full')}>
            {t('bk.full')}
          </button>
          <button type="button" className="button" onClick={() => fileInput.current?.click()}>
            {t('settings.import')}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json,.zip,.2027go"
            hidden
            aria-label={t('settings.import')}
            onChange={(e) => void readFile(e.target.files?.[0])}
          />
          <button type="button" className="button" onClick={saveICS}>
            {t('settings.icsExport')}
          </button>
          <button type="button" className="button" onClick={() => icsInput.current?.click()}>
            {t('settings.icsImport')}
          </button>
          <input ref={icsInput} type="file" accept="text/calendar,.ics" hidden aria-label={t('settings.icsImport')} onChange={(e) => void readICS(e.target.files?.[0])} />
          <button type="button" className="button danger" onClick={() => setConfirmErase(true)}>
            {t('settings.erase')}
          </button>
        </div>
        <p className="hint">{t('settings.exportHint')}</p>
        {canEncrypt() && (
          <div className="stack sub-form">
            <label className="inline-check">
              <input type="checkbox" checked={protect} onChange={(e) => setProtect(e.target.checked)} />
              <span>{t('bk.protect')}</span>
            </label>
            {protect && (
              <form className="plan-form" onSubmit={(e) => e.preventDefault()}>
                <Field label={t('bk.pass')} hint={t('bk.passHint', { n: PASSWORD_MIN })}>{(id) => <input id={id} type="password" autoComplete="new-password" value={pass.first} onChange={(e) => setPass({ ...pass, first: e.target.value })} />}</Field>
                <Field label={t('bk.passAgain')}>{(id) => <input id={id} type="password" autoComplete="new-password" value={pass.second} onChange={(e) => setPass({ ...pass, second: e.target.value })} />}</Field>
              </form>
            )}
          </div>
        )}
        {locked && (
          <form className="confirm" onSubmit={(e) => { e.preventDefault(); void readFile(locked, openWith); }}>
            <p>{t('bk.lockedFile', { name: locked.name })}</p>
            <Field label={t('bk.passOpen')}>{(id) => <input id={id} type="password" autoComplete="off" value={openWith} onChange={(e) => setOpenWith(e.target.value)} />}</Field>
            <div className="actions">
              <button type="button" className="button" onClick={() => { setLocked(null); setOpenWith(''); }}>{t('common.cancel')}</button>
              <button type="submit" className="button primary" disabled={busy || openWith === ''}>{t('bk.open')}</button>
            </div>
          </form>
        )}
        <AutoBackupPanel />
        {snapshot && (
          <div className="stack sub-form">
            <p className="hint">{t('bk.snapshot', { version: snapshot.version, date: i18n.date(todayISO(new Date(snapshot.savedAt), settings.timeZone), { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>
            <div className="actions">
              <button type="button" className="button small" onClick={saveSnapshot}>{t('bk.snapshotSave')}</button>
            </div>
          </div>
        )}

        {pendingImport && (
          <div className="confirm" role="alert">
            <p>{t('settings.importConfirm')}</p>
            <p>{t(pendingFiles.full ? 'bk.importFull' : 'bk.importRecords', { n: pendingFiles.files.length })}</p>
            {pendingImport.spirit.texts.length > 0 && <p>{t('settings.importTexts', { n: Object.keys(pendingTexts).length, total: pendingImport.spirit.texts.length })}</p>}
            <div className="actions">
              <button type="button" className="button" onClick={() => setPendingImport(null)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="button primary"
                onClick={async () => {
                  // Texts go back first, so the data never lists a text whose file is still on its way.
                  const { refused: refusedTexts } = await restoreTexts(pendingImport, pendingTexts, data.spirit.texts);
                  const { refused: refusedFiles } = await restoreFiles(pendingImport, pendingFiles.files, data);
                  const refused = refusedTexts + refusedFiles;
                  // A device that synchronises must not send the restored copy up as if records made since had been deleted.
                  await afterRestore();
                  dispatch({ type: 'data/replace', data: pendingImport });
                  setLimit(String(pendingImport.settings.dailyLimitMinutes));
                  setReserve(String(pendingImport.settings.reserveMinutes));
                  setWeekly(String(pendingImport.settings.weeklyLimitMinutes));
                  setHolidays(pendingImport.holidays);
                  setPendingImport(null);
                  setMessage(refused > 0 ? { text: t('settings.importTextsRefused', { n: refused }), tone: 'error' } : { text: t('settings.importOk'), tone: 'ok' });
                }}
              >
                {t('settings.importYes')}
              </button>
            </div>
          </div>
        )}
        {confirmErase && (
          <div className="confirm" role="alert">
            <p>{t('settings.eraseConfirm')}</p>
            <div className="actions">
              <button type="button" className="button" onClick={() => setConfirmErase(false)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="button danger"
                onClick={() => {
                  void files.clear();
                  void clearGithub();
                  void clearKeys();
                  void disableAuto();
                  void stopSync();
                  dispatch({ type: 'data/erase' });
                  setLimit('180');
                  setReserve('180');
                  setWeekly('900');
                  setHolidays([]);
                  setConfirmErase(false);
                  setMessage({ text: t('settings.erased'), tone: 'ok' });
                }}
              >
                {t('settings.eraseYes')}
              </button>
            </div>
          </div>
        )}
        {message && (
          <p className={message.tone === 'ok' ? 'notice' : 'notice error'} role="status">
            {message.text}
          </p>
        )}
      </section>

      <SyncPanel />

      <AppPanel />

      <section className="panel">
        <h2>{t('settings.sound')}</h2>
        <p>{t('settings.soundText')}</p>
        <p className="hint">{t('settings.version', { v: __APP_VERSION__ })}</p>
      </section>
    </section>
  );
}
