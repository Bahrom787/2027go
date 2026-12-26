import { useRef, useState } from 'react';
import { DEFAULT_LOOK, DEFAULT_SETTINGS } from '../domain/defaults';
import type { Accent, Look, NavView, Settings, ThemeMode } from '../domain/types';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { lookFrom, widgetsFrom } from '../storage/storage';
import { Field, ProgressBar, Segmented } from './controls';
import { download } from './download';

const ACCENTS: readonly Accent[] = ['ultramarine', 'emerald', 'plum', 'amber', 'rose', 'graphite', 'custom'];
const THEMES: readonly ThemeMode[] = ['system', 'light', 'dark', 'oled'];
type Snapshot = Pick<Settings, 'theme' | 'accent' | 'density' | 'textSize' | 'reduceMotion' | 'look'>;
const snap = (s: Settings): Snapshot => ({ theme: s.theme, accent: s.accent, density: s.density, textSize: s.textSize, reduceMotion: s.reduceMotion, look: s.look });

/** A slider with its value written beside it. */
function Range({ label, value, min, max, step = 1, unit, onChange }: { label: string; value: number; min: number; max: number; step?: number; unit: string; onChange: (v: number) => void }) {
  return (
    <Field label={label}>
      {(id) => (
        <div className="range-row">
          <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
          <output htmlFor={id}>{value}{unit}</output>
        </div>
      )}
    </Field>
  );
}

/**
 * The appearance editor: every change shows at once on the whole app (live preview), can be undone and redone,
 * and the whole look can be saved to a file and read back. It changes no records.
 */
export function LookEditor() {
  const { data, dispatch, i18n } = useStore();
  const { t } = i18n;
  const settings = data.settings;
  const look = settings.look;
  const opened = useRef<Snapshot>(snap(settings));
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const put = (next: Partial<Snapshot>) => dispatch({ type: 'settings/update', patch: next });
  const apply = (next: Partial<Snapshot>) => {
    setPast([...past.slice(-49), snap(settings)]);
    setFuture([]);
    setMessage(null);
    put(next);
  };
  const setLook = (patch: Partial<Look>) => apply({ look: { ...look, ...patch } });
  const undo = () => {
    const previous = past.at(-1);
    if (!previous) return;
    setPast(past.slice(0, -1));
    setFuture([...future, snap(settings)]);
    put(previous);
  };
  const redo = () => {
    const next = future.at(-1);
    if (!next) return;
    setFuture(future.slice(0, -1));
    setPast([...past, snap(settings)]);
    put(next);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (target instanceof HTMLInputElement && target.type === 'text') return;
    if (!(event.ctrlKey || event.metaKey) || event.code !== 'KeyZ' && event.code !== 'KeyY') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.code === 'KeyY' || event.shiftKey) redo();
    else undo();
  };

  const move = (view: NavView, step: -1 | 1) => {
    const order = [...look.navOrder];
    const at = order.indexOf(view);
    order.splice(at, 1);
    order.splice(at + step, 0, view);
    setLook({ navOrder: order });
  };
  const togglePrimary = (view: NavView, on: boolean) => setLook({ primary: on ? [...look.primary, view].slice(0, 4) : look.primary.filter((v) => v !== view) });

  const exportLook = () => {
    const body = { app: '2027go', kind: 'look', formatVersion: 1, ...snap(settings), widgets: settings.widgets };
    download(JSON.stringify(body, null, 2), 'application/json', '2027-look.json');
  };
  const importLook = async (picked: File | undefined) => {
    if (!picked) return;
    try {
      const raw = JSON.parse(await picked.text()) as Record<string, unknown>;
      if (raw.app !== '2027go' || raw.kind !== 'look') throw new Error('not-look');
      const pick = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);
      apply({
        theme: pick(raw.theme, THEMES, settings.theme),
        accent: pick(raw.accent, ACCENTS, settings.accent),
        density: pick(raw.density, ['comfortable', 'compact'] as const, settings.density),
        textSize: pick(raw.textSize, ['small', 'medium', 'large'] as const, settings.textSize),
        reduceMotion: raw.reduceMotion === true,
        // Saved layouts of the home screen stay as they are on this device.
        look: { ...lookFrom(raw.look), layouts: look.layouts },
      });
      if (Array.isArray(raw.widgets)) dispatch({ type: 'settings/update', patch: { widgets: widgetsFrom(raw.widgets) } });
      setMessage({ text: t('look.imported'), tone: 'ok' });
    } catch {
      setMessage({ text: t('look.importBad'), tone: 'error' });
    }
    if (file.current) file.current.value = '';
  };

  return (
    <section className="panel" aria-labelledby="look-title" onKeyDown={onKeyDown}>
      <h2 id="look-title">{t('settings.look')}</h2>
      <div className="actions">
        <button type="button" className="button small" disabled={past.length === 0} onClick={undo} aria-keyshortcuts="Control+Z">{t('look.undo')}</button>
        <button type="button" className="button small" disabled={future.length === 0} onClick={redo} aria-keyshortcuts="Control+Shift+Z">{t('look.redo')}</button>
        <button type="button" className="button small" onClick={() => apply(opened.current)}>{t('look.revert')}</button>
        <button type="button" className="button small" onClick={() => apply({ theme: DEFAULT_SETTINGS.theme, accent: DEFAULT_SETTINGS.accent, density: DEFAULT_SETTINGS.density, textSize: DEFAULT_SETTINGS.textSize, reduceMotion: false, look: { ...DEFAULT_LOOK, layouts: look.layouts } })}>{t('look.default')}</button>
      </div>
      <div className="look-grid">
        <div className="stack">
          <Segmented label={t('settings.theme')} value={settings.theme} onChange={(theme) => apply({ theme })} options={THEMES.map((value) => ({ value, label: t(`settings.theme.${value}`) }))} />
          <fieldset className="field">
            <legend>{t('settings.accent')}</legend>
            <div className="swatches">
              {ACCENTS.map((accent) => (
                <label key={accent} className={accent === settings.accent ? 'swatch on' : 'swatch'} data-accent-sample={accent} title={t(`accent.${accent}`)}>
                  <input type="radio" name="accent" checked={accent === settings.accent} aria-label={t(`accent.${accent}`)} onChange={() => apply({ accent })} />
                </label>
              ))}
            </div>
          </fieldset>
          {settings.accent === 'custom' && <Range label={t('look.accentHue')} value={look.accentHue} min={0} max={359} unit="°" onChange={(accentHue) => setLook({ accentHue })} />}
          <Field label={t('look.scheme')}>
            {(id) => (
              <select id={id} value={look.scheme} onChange={(e) => setLook({ scheme: e.target.value as Look['scheme'] })}>
                {(['neutral', 'cool', 'warm', 'forest', 'custom'] as const).map((s) => <option key={s} value={s}>{t(`look.scheme.${s}` as Key)}</option>)}
              </select>
            )}
          </Field>
          {look.scheme === 'custom' && <Range label={t('look.tintHue')} value={look.tintHue} min={0} max={359} unit="°" onChange={(tintHue) => setLook({ tintHue })} />}
          <Segmented label={t('look.background')} value={look.background} onChange={(background) => setLook({ background })} options={(['plain', 'soft', 'organic'] as const).map((value) => ({ value, label: t(`look.bg.${value}` as Key) }))} />
          <Range label={t('look.glass')} value={look.glass} min={0} max={60} step={5} unit="%" onChange={(glass) => setLook({ glass })} />
          <Range label={t('look.blur')} value={look.blur} min={0} max={24} unit=" px" onChange={(blur) => setLook({ blur })} />
          <Range label={t('look.radius')} value={look.radius} min={50} max={150} step={10} unit="%" onChange={(radius) => setLook({ radius })} />
          <div className="form-row">
            <Field label={t('look.font')}>
              {(id) => <select id={id} value={look.font} onChange={(e) => setLook({ font: e.target.value as Look['font'] })}>{(['onest', 'system', 'serif', 'rounded'] as const).map((f) => <option key={f} value={f}>{t(`look.font.${f}` as Key)}</option>)}</select>}
            </Field>
            <Field label={t('look.heading')}>
              {(id) => <select id={id} value={look.heading} onChange={(e) => setLook({ heading: e.target.value as Look['heading'] })}>{(['unbounded', 'onest', 'system', 'serif'] as const).map((f) => <option key={f} value={f}>{t(`look.font.${f}` as Key)}</option>)}</select>}
            </Field>
          </div>
          <Segmented label={t('settings.density')} value={settings.density} onChange={(density) => apply({ density })} options={(['comfortable', 'compact'] as const).map((value) => ({ value, label: t(`settings.density.${value}`) }))} />
          <Segmented label={t('settings.textSize')} value={settings.textSize} onChange={(textSize) => apply({ textSize })} options={(['small', 'medium', 'large'] as const).map((value) => ({ value, label: t(`settings.textSize.${value}`) }))} />
          <label className="toggle"><input type="checkbox" checked={settings.reduceMotion} onChange={(e) => apply({ reduceMotion: e.target.checked })} /><span>{t('settings.reduceMotion')}</span></label>
          <label className="toggle"><input type="checkbox" checked={look.light} onChange={(e) => setLook({ light: e.target.checked })} /><span>{t('look.light')}</span></label>
          <label className="toggle"><input type="checkbox" checked={look.sidebar === 'compact'} onChange={(e) => setLook({ sidebar: e.target.checked ? 'compact' : 'full' })} /><span>{t('look.compactMenu')}</span></label>
        </div>
        <aside className="look-preview" aria-label={t('look.preview')}>
          <strong>{t('look.preview')}</strong>
          <div className="sample">
            <h3>{t('look.sampleTitle')}</h3>
            <p className="muted">{t('look.sampleText')}</p>
            <ProgressBar percent={62} label={t('look.sampleTitle')} />
            <div className="actions">
              <span className="button small primary">{t('common.save')}</span>
              <span className="button small">{t('common.cancel')}</span>
              <span className="chip"><span>{t('look.sampleChip')}</span></span>
            </div>
          </div>
          <p className="hint">{t('look.previewHint')}</p>
        </aside>
      </div>

      <fieldset className="field">
        <legend>{t('look.menu')}</legend>
        <p className="hint">{t('look.menuHint')}</p>
        <ol className="rows menu-order">
          {look.navOrder.map((view, i) => (
            <li key={view}>
              <span className="grow">{t(`nav.${view}`)}</span>
              <label className="inline-check">
                <input type="checkbox" checked={look.primary.includes(view)} disabled={!look.primary.includes(view) && look.primary.length >= 4} onChange={(e) => togglePrimary(view, e.target.checked)} />
                <span>{t('look.onPhoneBar')}</span>
              </label>
              <button type="button" className="button small" disabled={i === 0} aria-label={t('look.up', { name: t(`nav.${view}`) })} onClick={() => move(view, -1)}>↑</button>
              <button type="button" className="button small" disabled={i === look.navOrder.length - 1} aria-label={t('look.down', { name: t(`nav.${view}`) })} onClick={() => move(view, 1)}>↓</button>
            </li>
          ))}
        </ol>
      </fieldset>

      <div className="actions">
        <button type="button" className="button" onClick={exportLook}>{t('look.export')}</button>
        <button type="button" className="button" onClick={() => file.current?.click()}>{t('look.import')}</button>
        <input ref={file} type="file" accept="application/json,.json" hidden aria-label={t('look.import')} onChange={(e) => void importLook(e.target.files?.[0])} />
      </div>
      {message && <p className={message.tone === 'error' ? 'notice error' : 'notice'} role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</p>}
      <p className="hint">{t('look.sources')}</p>
    </section>
  );
}
