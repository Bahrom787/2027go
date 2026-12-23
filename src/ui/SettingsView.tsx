import { useRef, useState } from 'react';
import { DAILY_LIMIT_MAX, DAILY_LIMIT_MIN } from '../domain/defaults';
import { isTimeZone, todayISO } from '../domain/dates';
import type { Accent, AppData } from '../domain/types';
import { useStore } from '../state/store';
import { exportData, importData } from '../storage/storage';
import { Field, Segmented, WeekdayPicker } from './controls';
import { Modal } from './Modal';
import { ProfileForm, ProfileSummary } from './ProfileForm';

const ACCENTS: readonly Accent[] = ['ultramarine', 'emerald', 'plum', 'amber', 'rose', 'graphite'];

export function SettingsView() {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const { settings } = data;
  const [limit, setLimit] = useState(String(settings.dailyLimitMinutes));
  const [reserve, setReserve] = useState(String(settings.reserveMinutes));
  const [editProfile, setEditProfile] = useState(false);
  const zones = [...new Set(['Asia/Tashkent', settings.timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone, ...Intl.supportedValuesOf('timeZone')])].filter(isTimeZone);
  const [pendingImport, setPendingImport] = useState<AppData | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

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

  const saveCopy = () => {
    const blob = new Blob([exportData(data)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `2027-backup-${todayISO(new Date(), settings.timeZone)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setMessage(null);
    try {
      setPendingImport(importData(await file.text()));
    } catch {
      setPendingImport(null);
      setMessage({ text: t('settings.importBad'), tone: 'error' });
    }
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
        {data.profile ? <ProfileSummary profile={data.profile} /> : <p className="muted">{t('settings.profileEmpty')}</p>}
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
        <WeekdayPicker
          label={t('settings.restDays')}
          hint={t('settings.restHint')}
          value={settings.restWeekdays}
          onChange={(restWeekdays) => dispatch({ type: 'settings/update', patch: { restWeekdays } })}
        />
        <p className="hint">{t('settings.replanNote')}</p>
      </section>

      <section className="panel">
        <h2>{t('settings.data')}</h2>
        <p>{t('settings.privacy')}</p>
        <div className="actions">
          <button type="button" className="button" onClick={saveCopy}>
            {t('settings.export')}
          </button>
          <button type="button" className="button" onClick={() => fileInput.current?.click()}>
            {t('settings.import')}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            aria-label={t('settings.import')}
            onChange={(e) => void readFile(e.target.files?.[0])}
          />
          <button type="button" className="button danger" onClick={() => setConfirmErase(true)}>
            {t('settings.erase')}
          </button>
        </div>
        <p className="hint">{t('settings.exportHint')}</p>

        {pendingImport && (
          <div className="confirm" role="alert">
            <p>{t('settings.importConfirm')}</p>
            <div className="actions">
              <button type="button" className="button" onClick={() => setPendingImport(null)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="button primary"
                onClick={() => {
                  dispatch({ type: 'data/replace', data: pendingImport });
                  setLimit(String(pendingImport.settings.dailyLimitMinutes));
                  setReserve(String(pendingImport.settings.reserveMinutes));
                  setPendingImport(null);
                  setMessage({ text: t('settings.importOk'), tone: 'ok' });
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
                  dispatch({ type: 'data/erase' });
                  setLimit('180');
                  setReserve('180');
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

      <section className="panel">
        <h2>{t('settings.sound')}</h2>
        <p>{t('settings.soundText')}</p>
        <p className="hint">{t('settings.version', { v: __APP_VERSION__ })}</p>
      </section>
    </section>
  );
}
