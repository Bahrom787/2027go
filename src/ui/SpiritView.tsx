import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { loadOfficialArabic, SURAHS } from '../content/quran';
import { clampToYear, isValidISO, minuteOfDay, YEAR_END, YEAR_START } from '../domain/dates';
import { newId, TASK_EXTRAS } from '../domain/defaults';
import { HIJRI_DAYS, hijriDaysBetween, hijriSupported, toHijri } from '../domain/hijri';
import { METHOD_IDS, MOMENTS, nextPrayer, PLACES, PRAYERS } from '../domain/prayer';
import { ayahRef, checkOfficialText, findAyahs, findSurahs, parseQuranText, type QuranText, type Surah } from '../domain/quran';
import { prayerTimesOn } from '../domain/spirit';
import { fromMinutes } from '../domain/time';
import { dayLoad } from '../domain/schedule';
import type { ImportedText, LifeNote, Spirit, SpiritGoal, SpiritMaterial } from '../domain/types';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { files } from '../storage/db';
import { textFileId } from '../storage/texts';
import { Field, Segmented } from './controls';
import { Icon } from './Icon';
import { Block } from './StudyBits';

type Mode = 'prayers' | 'calendar' | 'quran' | 'study' | 'notes';
const MODES: readonly Mode[] = ['prayers', 'calendar', 'quran', 'study', 'notes'];
const KINDS: readonly SpiritMaterial['kind'][] = ['book', 'lecture', 'article', 'course', 'other'];
const STATES: readonly SpiritMaterial['state'][] = ['planned', 'current', 'done'];
const sessionId = (materialId: string) => `spirit-${materialId}-`;
const PAGE = 40;
const fileId = textFileId;
const zones: string[] = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];

function Prayers() {
  const { data, dispatch, today, now, i18n } = useStore();
  const { t } = i18n;
  const { spirit, settings } = data;
  const [date, setDate] = useState(clampToYear(today));
  const [place, setPlace] = useState({ name: spirit.place?.name ?? '', lat: spirit.place ? String(spirit.place.lat) : '', lon: spirit.place ? String(spirit.place.lon) : '' });
  const [error, setError] = useState(false);
  const set = (patch: Partial<Spirit>) => dispatch({ type: 'spirit/set', patch });
  const times = spirit.place && isValidISO(date) ? prayerTimesOn(spirit, date, settings.timeZone) : null;
  const minute = minuteOfDay(now, settings.timeZone);
  const next = times && date === today ? nextPrayer(times, minute) : null;
  const savePlace = (event: FormEvent) => {
    event.preventDefault();
    const lat = Number(place.lat.replace(',', '.'));
    const lon = Number(place.lon.replace(',', '.'));
    if (place.lat.trim() === '' || place.lon.trim() === '' || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return setError(true);
    setError(false);
    set({ place: { name: place.name.trim() || `${lat}, ${lon}`, lat, lon } });
  };
  return (
    <div className="study-grid">
      <div className="stack">
      <Block title={t('pray.times')} meta={spirit.place?.name}>
        {!times ? (
          <p className="muted">{t('pray.noPlace')}</p>
        ) : (
          <>
            <Field label={t('pray.date')}>{(id) => <input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
            <ul className="rows prayer-times">
              {MOMENTS.map((m) => (
                <li key={m} className={m === next ? 'next' : m === 'sunrise' ? 'minor' : undefined}>
                  <span className="grow">{t(`pray.${m}`)}</span>
                  {m === next && <span className="mark ok">{t('pray.next')}</span>}
                  <strong>{times[m] === null ? t('pray.none') : fromMinutes(times[m]!)}</strong>
                </li>
              ))}
            </ul>
            <p className="hint">{t('pray.zone', { zone: settings.timeZone })}</p>
          </>
        )}
        <p className="hint">{t('pray.verify')}</p>
      </Block>
      <Block title={t('pray.remind')}>
        <label className="inline-check">
          <input type="checkbox" checked={spirit.remind.on} onChange={(e) => set({ remind: { ...spirit.remind, on: e.target.checked } })} />
          <span>{t('pray.remindOn')}</span>
        </label>
        <Field label={t('pray.before')}>
          {(id) => <input id={id} type="number" min={0} max={60} value={spirit.remind.before} disabled={!spirit.remind.on} onChange={(e) => { const v = Math.round(Number(e.target.value)); if (v >= 0 && v <= 60) set({ remind: { ...spirit.remind, before: v } }); }} />}
        </Field>
        <div className="sections-list">
          {PRAYERS.map((p) => (
            <label key={p} className="inline-check">
              <input type="checkbox" checked={spirit.remind.prayers[p]} disabled={!spirit.remind.on} onChange={(e) => set({ remind: { ...spirit.remind, prayers: { ...spirit.remind.prayers, [p]: e.target.checked } } })} />
              <span>{t(`pray.${p}`)}</span>
            </label>
          ))}
        </div>
        <label className="inline-check">
          <input type="checkbox" checked={spirit.inCalendar} onChange={(e) => set({ inCalendar: e.target.checked })} />
          <span>{t('pray.inCalendar')}</span>
        </label>
        <p className="hint">{t('pray.remindHint')}</p>
      </Block>
      </div>

      <Block title={t('pray.setup')}>
        <form className="stack" onSubmit={savePlace}>
          <Field label={t('pray.preset')}>
            {(id) => (
              <select id={id} value="" onChange={(e) => { const p = PLACES.find((x) => x.id === e.target.value); if (p) setPlace({ name: t(`place.${p.id}` as Key), lat: String(p.lat), lon: String(p.lon) }); }}>
                <option value="">{t('pray.presetNone')}</option>
                {PLACES.map((p) => <option key={p.id} value={p.id}>{t(`place.${p.id}` as Key)}</option>)}
              </select>
            )}
          </Field>
          <Field label={t('pray.placeName')}>{(id) => <input id={id} maxLength={80} value={place.name} onChange={(e) => setPlace({ ...place, name: e.target.value })} />}</Field>
          <div className="row">
            <Field label={t('pray.lat')}>{(id) => <input id={id} inputMode="decimal" maxLength={12} value={place.lat} onChange={(e) => setPlace({ ...place, lat: e.target.value })} />}</Field>
            <Field label={t('pray.lon')}>{(id) => <input id={id} inputMode="decimal" maxLength={12} value={place.lon} onChange={(e) => setPlace({ ...place, lon: e.target.value })} />}</Field>
          </div>
          {error && <p className="error" role="alert">{t('pray.errPlace')}</p>}
          <button type="submit" className="button primary">{t('pray.savePlace')}</button>
        </form>
        <Field label={t('pray.method')}>
          {(id) => (
            <select id={id} value={spirit.method} onChange={(e) => set({ method: e.target.value as Spirit['method'] })}>
              {METHOD_IDS.map((m) => <option key={m} value={m}>{t(`pray.method.${m}`)}</option>)}
            </select>
          )}
        </Field>
        {spirit.method === 'custom' && (
          <div className="row">
            {(['fajr', 'isha'] as const).map((k) => (
              <Field key={k} label={t(`pray.angle.${k}`)}>
                {(id) => <input id={id} type="number" min={5} max={25} step={0.5} value={spirit.custom[k]} onChange={(e) => { const v = Number(e.target.value); if (v >= 5 && v <= 25) set({ custom: { ...spirit.custom, [k]: v } }); }} />}
              </Field>
            ))}
          </div>
        )}
        <Field label={t('pray.asrRule')}>
          {(id) => (
            <select id={id} value={spirit.asr} onChange={(e) => set({ asr: e.target.value as Spirit['asr'] })}>
              <option value="standard">{t('pray.asr.standard')}</option>
              <option value="hanafi">{t('pray.asr.hanafi')}</option>
            </select>
          )}
        </Field>
        <Field label={t('pray.timeZone')}>
          {(id) => (
            <select id={id} value={settings.timeZone} onChange={(e) => dispatch({ type: 'settings/update', patch: { timeZone: e.target.value } })}>
              {(zones.includes(settings.timeZone) ? zones : [settings.timeZone, ...zones]).map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
          )}
        </Field>
        <fieldset className="source-form">
          <legend>{t('pray.adjust')}</legend>
          <div className="adjust-grid">
            {PRAYERS.map((p) => (
              <Field key={p} label={t(`pray.${p}`)}>
                {(id) => <input id={id} type="number" min={-60} max={60} value={spirit.adjust[p]} onChange={(e) => { const v = Math.round(Number(e.target.value)); if (v >= -60 && v <= 60) set({ adjust: { ...spirit.adjust, [p]: v } }); }} />}
              </Field>
            ))}
          </div>
          <p className="hint">{t('pray.adjustHint')}</p>
        </fieldset>
      </Block>

    </div>
  );
}

function HijriCalendar() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const shift = data.spirit.hijriShift;
  const hijri = toHijri(today, shift);
  const days = useMemo(() => hijriDaysBetween(YEAR_START, YEAR_END, shift), [shift]);
  const name = (h: { year: number; month: number; day: number }) => t('hij.date', { day: h.day, month: t(`hij.m${h.month}` as Key), year: h.year });
  // A browser without the Umm al-Qura tables would silently show another calendar: better to say so.
  if (!hijriSupported) return <p className="notice">{t('hij.unsupported')}</p>;
  return (
    <div className="study-grid">
      <Block title={t('hij.today')}>
        <p className="pacer">{name(hijri)}</p>
        <p className="muted">{i18n.date(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        <Field label={t('hij.shift')} hint={t('hij.shiftHint')}>
          {(id) => (
            <select id={id} value={shift} onChange={(e) => dispatch({ type: 'spirit/set', patch: { hijriShift: Number(e.target.value) } })}>
              {[-2, -1, 0, 1, 2].map((n) => <option key={n} value={n}>{n === 0 ? t('hij.shift0') : t('hij.shiftN', { n: n > 0 ? `+${n}` : String(n) })}</option>)}
            </select>
          )}
        </Field>
        <p className="hint">{t('hij.note')}</p>
      </Block>
      <Block title={t('hij.days')} meta={String(HIJRI_DAYS.length)}>
        <ul className="rows">
          {days.map((d) => (
            <li key={d.date} className={d.date < today ? 'past' : undefined}>
              <span className="grow">
                <strong>{t(`hij.day.${d.id}` as Key)}</strong>
                <span className="muted">{name(d.hijri)}</span>
              </span>
              <span>{i18n.date(d.date, { day: 'numeric', month: 'long' })}</span>
            </li>
          ))}
        </ul>
        <p className="hint">{t('hij.daysHint')}</p>
      </Block>
    </div>
  );
}

const loaded = new Map<string, QuranText>();

function Quran() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const { spirit } = data;
  const [texts, setTexts] = useState<Record<string, QuranText>>({});
  const [checked, setChecked] = useState(false);
  // The embedded Tanzil text, when the build carries the official file and it passes the check.
  const [official, setOfficial] = useState<QuranText | null>(null);
  useEffect(() => {
    let live = true;
    void loadOfficialArabic().then((raw) => {
      const result = raw === null ? null : checkOfficialText(raw, SURAHS);
      if (live && result?.ok) setOfficial(result.text);
    });
    return () => {
      live = false;
    };
  }, []);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const arabicInput = useRef<HTMLInputElement>(null);
  const transInput = useRef<HTMLInputElement>(null);
  const day = clampToYear(today);
  const ids = spirit.texts.map((x) => x.id).join(',');
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list of texts is followed by their ids
  useEffect(() => {
    let live = true;
    void (async () => {
      const next: Record<string, QuranText> = {};
      for (const item of spirit.texts) {
        let text = loaded.get(item.id);
        if (!text) {
          const blob = await files.get(fileId(item.id));
          const parsed = blob ? parseQuranText(await blob.text(), SURAHS, item.kind) : null;
          if (parsed?.ok) {
            text = parsed.text;
            loaded.set(item.id, text);
          }
        }
        if (text) next[item.id] = text;
      }
      if (live) {
        setTexts(next);
        setChecked(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [ids]);
  const arabic = spirit.texts.find((x) => x.kind === 'arabic');
  const translations = spirit.texts.filter((x) => x.kind === 'translation');
  const importFile = async (kind: ImportedText['kind'], file: File | undefined) => {
    if (!file) return;
    const raw = await file.text();
    const parsed = parseQuranText(raw, SURAHS, kind);
    if (arabicInput.current) arabicInput.current.value = '';
    if (transInput.current) transInput.current.value = '';
    if (!parsed.ok) return setMessage({ text: t(`qur.err.${parsed.reason}`, { line: parsed.line ?? 0 }), tone: 'error' });
    const item: ImportedText = { id: newId(), kind, name: file.name.replace(/\.[^.]+$/, '').slice(0, 80) || t(`qur.kind.${kind}`), addedAt: day };
    // The file is stored as it came, byte for byte: the text is never rewritten.
    if (!(await files.put(fileId(item.id), new Blob([raw], { type: 'text/plain' })))) return setMessage({ text: t('qur.err.store'), tone: 'error' });
    if (kind === 'arabic' && arabic) void files.remove(fileId(arabic.id));
    loaded.set(item.id, parsed.text);
    dispatch({ type: 'spirit/save', list: 'texts', item });
    setMessage({ text: t('qur.imported', { name: item.name }), tone: 'ok' });
  };
  const removeText = (item: ImportedText) => {
    void files.remove(fileId(item.id));
    loaded.delete(item.id);
    dispatch({ type: 'spirit/delete', list: 'texts', id: item.id });
  };
  const surah = open === null ? null : SURAHS[open - 1]!;
  const name = (s: Surah) => (i18n.locale === 'ru' ? s.ru : s.en);
  const found = findSurahs(SURAHS, query);
  const sources = [...(official && !arabic ? [{ name: t('qur.official'), text: official }] : []), ...spirit.texts.flatMap((item) => (texts[item.id] ? [{ name: item.name, text: texts[item.id]! }] : []))];
  const hits = query.trim().length >= 2 ? sources.flatMap((source) => findAyahs(source.text, query, 30).map((h) => ({ ...h, from: source.name }))).slice(0, 60) : [];
  const go = (sura: number, aya = 1) => {
    setOpen(sura);
    setShown(Math.max(PAGE, Math.ceil(aya / PAGE) * PAGE));
    window.scrollTo(0, 0);
  };
  const bookmarked = (sura: number, aya: number) => spirit.bookmarks.find((b) => b.sura === sura && b.aya === aya);

  if (surah) {
    const ar = arabic ? texts[arabic.id] : (official ?? undefined);
    return (
      <article className="panel study-block article">
        <div className="actions">
          <button type="button" className="button small" onClick={() => setOpen(null)}>
            <Icon name="left" size={16} /> {t('qur.toList')}
          </button>
          {surah.n > 1 && <button type="button" className="button small" onClick={() => go(surah.n - 1)}>{t('qur.prev')}</button>}
          {surah.n < 114 && <button type="button" className="button small" onClick={() => go(surah.n + 1)}>{t('qur.nextSurah')}</button>}
        </div>
        <div className="article-head">
          <p className="muted">{t('qur.surahN', { n: surah.n })}</p>
          <h2>{name(surah)[0]}</h2>
          <p className="ja" lang="ar" dir="rtl">{surah.ar}</p>
          <p className="muted">{[name(surah)[1], t('qur.ayahs', { n: surah.ayahs }), t(surah.meccan ? 'qur.meccan' : 'qur.medinan')].join(' · ')}</p>
        </div>
        {!ar && translations.every((item) => !texts[item.id]) && <p className="hint">{t('qur.noText')}</p>}
        <ol className="ayahs">
          {Array.from({ length: Math.min(shown, surah.ayahs) }, (_, i) => i + 1).map((aya) => {
            const mark = bookmarked(surah.n, aya);
            const here = spirit.last?.sura === surah.n && spirit.last.aya === aya;
            return (
              <li key={aya} className={here ? 'here' : undefined}>
                <span className="ayah-n">{ayahRef(surah.n, aya)}</span>
                <div className="grow">
                  {ar && <p className="ayah-ar" lang="ar" dir="rtl">{ar.ayahs[surah.n]![aya - 1]}</p>}
                  {translations.map((item) => (texts[item.id] ? <p key={item.id}>{texts[item.id]!.ayahs[surah.n]![aya - 1]}</p> : null))}
                  <div className="quick">
                    <button type="button" className={here ? 'button small on' : 'button small'} aria-pressed={here} aria-label={t('qur.hereOf', { ref: ayahRef(surah.n, aya) })} onClick={() => dispatch({ type: 'spirit/set', patch: { last: { sura: surah.n, aya, at: day } } })}>
                      {t(here ? 'qur.hereNow' : 'qur.here')}
                    </button>
                    <button type="button" className={mark ? 'button small on' : 'button small'} aria-pressed={Boolean(mark)} aria-label={t(mark ? 'qur.unmarkOf' : 'qur.markOf', { ref: ayahRef(surah.n, aya) })} onClick={() => (mark ? dispatch({ type: 'spirit/delete', list: 'bookmarks', id: mark.id }) : dispatch({ type: 'spirit/save', list: 'bookmarks', item: { id: newId(), sura: surah.n, aya, note: '', createdAt: day } }))}>
                      {t(mark ? 'qur.marked' : 'qur.mark')}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        {shown < surah.ayahs && <button type="button" className="button" onClick={() => setShown(shown + PAGE)}>{t('qur.more', { n: surah.ayahs - shown })}</button>}
        {ar?.notice && (
          <details>
            <summary>{t('qur.notice')}</summary>
            <pre className="notice-text">{ar.notice}</pre>
          </details>
        )}
      </article>
    );
  }

  return (
    <div className="stack">
      <div className="study-grid">
        <Block title={t('qur.reading')}>
          {spirit.last ? (
            <>
              <p>{t('qur.last', { ref: ayahRef(spirit.last.sura, spirit.last.aya), name: name(SURAHS[spirit.last.sura - 1]!)[0], date: i18n.date(spirit.last.at, { day: 'numeric', month: 'long' }) })}</p>
              <button type="button" className="button primary" onClick={() => go(spirit.last!.sura, spirit.last!.aya)}>{t('qur.continue')}</button>
            </>
          ) : (
            <p className="muted">{t('qur.noLast')}</p>
          )}
          <p className="hint">{t('qur.gentle')}</p>
        </Block>
        <Block title={t('qur.texts')}>
          {official && (
            <p className="notice">{t(arabic ? 'qur.officialReplaced' : 'qur.officialOn')}</p>
          )}
          {spirit.texts.length === 0 ? <p className="muted">{t(official ? 'qur.textsOwnEmpty' : 'qur.textsEmpty')}</p> : (
            <ul className="rows">
              {spirit.texts.map((item) => (
                <li key={item.id}>
                  <span className="grow">
                    <strong>{item.name}</strong>
                    <span className="muted">{t(`qur.kind.${item.kind}`)}{checked && !texts[item.id] ? ` · ${t('qur.missing')}` : ''}</span>
                  </span>
                  <button type="button" className="icon-button" aria-label={t('month.remove', { text: item.name })} onClick={() => removeText(item)}>
                    <Icon name="close" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="actions">
            <button type="button" className="button" onClick={() => arabicInput.current?.click()}>{t('qur.importArabic')}</button>
            <button type="button" className="button" onClick={() => transInput.current?.click()}>{t('qur.importTrans')}</button>
            <input ref={arabicInput} type="file" accept=".txt,text/plain" hidden aria-label={t('qur.importArabic')} onChange={(e) => void importFile('arabic', e.target.files?.[0])} />
            <input ref={transInput} type="file" accept=".txt,text/plain" hidden aria-label={t('qur.importTrans')} onChange={(e) => void importFile('translation', e.target.files?.[0])} />
          </div>
          {message && <p className={message.tone === 'error' ? 'notice error' : 'notice'} role={message.tone === 'error' ? 'alert' : 'status'}>{message.text}</p>}
          <p className="hint">{t('qur.importHint')}</p>
          <p className="hint">{t('qur.rights')}</p>
          <p className="hint">{t('qur.backupNote')}</p>
        </Block>
      </div>
      <Block title={t('qur.catalog')} meta={String(found.length)}>
        <input type="search" value={query} maxLength={60} placeholder={t('qur.search')} aria-label={t('qur.search')} onChange={(e) => setQuery(e.target.value)} />
        {hits.length > 0 && (
          <>
            <h3>{t('qur.hits', { n: hits.length })}</h3>
            <ul className="rows">
              {hits.map((h) => (
                <li key={`${h.from}${h.sura}:${h.aya}`}>
                  <button type="button" className="row-open grow" aria-label={t('qur.openRef', { ref: ayahRef(h.sura, h.aya) })} onClick={() => go(h.sura, h.aya)}>
                    <strong>{ayahRef(h.sura, h.aya)} · {name(SURAHS[h.sura - 1]!)[0]}</strong>
                    <span className="clip" dir="auto">{h.text}</span>
                    <span className="muted">{h.from}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {found.length === 0 ? <p className="muted">{t('kar.nothing')}</p> : (
          <ul className="rows surahs">
            {found.map((s) => (
              <li key={s.n}>
                <button type="button" className="row-open grow" aria-label={t('qur.openSurah', { n: s.n, name: name(s)[0] })} onClick={() => go(s.n)}>
                  <strong>{s.n}. {name(s)[0]}</strong>
                  <span className="muted">{[name(s)[1], t('qur.ayahs', { n: s.ayahs }), t(s.meccan ? 'qur.meccan' : 'qur.medinan')].join(' · ')}</span>
                </button>
                <span lang="ar" dir="rtl" className="surah-ar">{s.ar}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">{t('qur.catalogSource')}</p>
      </Block>
    </div>
  );
}

function Notes() {
  const { data, dispatch, today, i18n } = useStore();
  const { t } = i18n;
  const { spirit } = data;
  const blank = (): LifeNote => ({ id: newId(), title: '', text: '', updatedAt: clampToYear(today) });
  const [note, setNote] = useState<LifeNote>(blank);
  const editing = spirit.notes.some((n) => n.id === note.id);
  const name = (n: number) => (i18n.locale === 'ru' ? SURAHS[n - 1]!.ru[0] : SURAHS[n - 1]!.en[0]);
  return (
    <div className="study-grid">
      <Block title={t(editing ? 'note.edit' : 'spi.noteNew')}>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            if (!note.title.trim() && !note.text.trim()) return;
            dispatch({ type: 'spirit/save', list: 'notes', item: { ...note, title: note.title.trim() || t('note.untitled'), updatedAt: clampToYear(today) } });
            setNote(blank());
          }}
        >
          <Field label={t('note.title')}>{(id) => <input id={id} value={note.title} maxLength={160} onChange={(e) => setNote({ ...note, title: e.target.value })} />}</Field>
          <Field label={t('note.text')}>{(id) => <textarea id={id} rows={6} maxLength={20000} value={note.text} onChange={(e) => setNote({ ...note, text: e.target.value })} />}</Field>
          <div className="actions">
            <button type="submit" className="button primary">{t('note.save')}</button>
            {editing && <button type="button" className="button" onClick={() => setNote(blank())}>{t('common.cancel')}</button>}
          </div>
        </form>
        <p className="hint">{t('spi.private')}</p>
      </Block>
      <Block title={t('spi.notes')} meta={spirit.notes.length > 0 ? String(spirit.notes.length) : undefined}>
        {spirit.notes.length === 0 ? <p className="muted">{t('note.none')}</p> : (
          <ul className="rows">
            {[...spirit.notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((n) => (
              <li key={n.id}>
                <span className="grow">
                  <strong>{n.title}</strong>
                  {n.text && <span className="clip">{n.text}</span>}
                </span>
                <button type="button" className="icon-button" aria-label={t('note.open', { title: n.title })} onClick={() => setNote(n)}><Icon name="edit" size={16} /></button>
                <button type="button" className="icon-button" aria-label={t('month.remove', { text: n.title })} onClick={() => dispatch({ type: 'spirit/delete', list: 'notes', id: n.id })}><Icon name="close" size={16} /></button>
              </li>
            ))}
          </ul>
        )}
      </Block>
      <Block title={t('qur.bookmarks')} meta={spirit.bookmarks.length > 0 ? String(spirit.bookmarks.length) : undefined}>
        {spirit.bookmarks.length === 0 ? <p className="muted">{t('qur.bookmarksEmpty')}</p> : (
          <ul className="rows">
            {spirit.bookmarks.map((b) => (
              <li key={b.id}>
                <span className="grow">
                  <strong>{ayahRef(b.sura, b.aya)} · {name(b.sura)}</strong>
                  <input value={b.note} maxLength={300} placeholder={t('qur.bookmarkNote')} aria-label={t('qur.bookmarkNoteOf', { ref: ayahRef(b.sura, b.aya) })} onChange={(e) => dispatch({ type: 'spirit/save', list: 'bookmarks', item: { ...b, note: e.target.value } })} />
                </span>
                <button type="button" className="icon-button" aria-label={t('month.remove', { text: ayahRef(b.sura, b.aya) })} onClick={() => dispatch({ type: 'spirit/delete', list: 'bookmarks', id: b.id })}><Icon name="close" size={16} /></button>
              </li>
            ))}
          </ul>
        )}
      </Block>
    </div>
  );
}

function Study() {
  const { data, dispatch, today, i18n, limitFor } = useStore();
  const { t } = i18n;
  const { spirit } = data;
  const day = clampToYear(today);
  const blankGoal = (): SpiritGoal => ({ id: newId(), text: '', note: '', reached: false });
  const blankMaterial = (): SpiritMaterial => ({ id: newId(), title: '', kind: 'book', where: '', note: '', state: 'planned' });
  const [goal, setGoal] = useState<SpiritGoal>(blankGoal);
  const [material, setMaterial] = useState<SpiritMaterial>(blankMaterial);
  const [plan, setPlan] = useState<{ id: string; date: string; minutes: string; error: string } | null>(null);
  const editingGoal = spirit.goals.some((g) => g.id === goal.id);
  const editingMaterial = spirit.materials.some((m) => m.id === material.id);
  const sessions = (id: string) => data.tasks.filter((x) => x.id.startsWith(sessionId(id)) && x.deletedAt === null && x.date >= day && x.status === 'planned').sort((a, b) => a.date.localeCompare(b.date));
  const addSession = (m: SpiritMaterial) => {
    if (!plan) return;
    const minutes = Math.round(Number(plan.minutes));
    if (!isValidISO(plan.date) || clampToYear(plan.date) !== plan.date || plan.date < day) return setPlan({ ...plan, error: t('spi.errDate') });
    if (!(minutes >= 10 && minutes <= 180)) return setPlan({ ...plan, error: t('spi.errMinutes') });
    // Study never pushes a day over its limit: sleep and rest stay as they are.
    if (dayLoad(data.tasks, plan.date) + minutes > limitFor(plan.date)) return setPlan({ ...plan, error: t('spi.errFull') });
    dispatch({
      type: 'task/add',
      task: { ...TASK_EXTRAS, id: `${sessionId(m.id)}${newId()}`, goalId: null, title: t('spi.session', { title: m.title }), date: plan.date, minutes, slot: 'day', time: null, status: 'planned', doneMinutes: null, origin: 'manual', locked: false, patternDate: null },
    });
    setPlan(null);
  };
  return (
    <div className="study-grid">
      <div className="stack">
        <Block title={t(editingGoal ? 'spi.goalEdit' : 'spi.goalNew')}>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              if (!goal.text.trim()) return;
              dispatch({ type: 'spirit/save', list: 'goals', item: { ...goal, text: goal.text.trim() } });
              setGoal(blankGoal());
            }}
          >
            <Field label={t('spi.goalText')}>{(id) => <input id={id} value={goal.text} maxLength={200} onChange={(e) => setGoal({ ...goal, text: e.target.value })} />}</Field>
            <Field label={t('spi.goalNote')}>{(id) => <textarea id={id} rows={2} maxLength={2000} value={goal.note} onChange={(e) => setGoal({ ...goal, note: e.target.value })} />}</Field>
            <div className="actions">
              <button type="submit" className="button primary">{t('spi.goalSave')}</button>
              {editingGoal && <button type="button" className="button" onClick={() => setGoal(blankGoal())}>{t('common.cancel')}</button>}
            </div>
          </form>
          <p className="hint">{t('spi.goalHint')}</p>
        </Block>
        <Block title={t('spi.goals')} meta={spirit.goals.length > 0 ? String(spirit.goals.length) : undefined}>
          {spirit.goals.length === 0 ? <p className="muted">{t('spi.goalsEmpty')}</p> : (
            <ul className="rows">
              {spirit.goals.map((g) => (
                <li key={g.id}>
                  <div className="grow">
                    <strong>{g.text}</strong>
                    {g.note && <span className="clip">{g.note}</span>}
                    <label className="inline-check">
                      <input type="checkbox" checked={g.reached} aria-label={t('spi.goalReachedOf', { text: g.text })} onChange={(e) => dispatch({ type: 'spirit/save', list: 'goals', item: { ...g, reached: e.target.checked } })} />
                      <span>{t('spi.goalReached')}</span>
                    </label>
                  </div>
                  <button type="button" className="icon-button" aria-label={t('spi.editOf', { text: g.text })} onClick={() => setGoal(g)}><Icon name="edit" size={16} /></button>
                  <button type="button" className="icon-button" aria-label={t('month.remove', { text: g.text })} onClick={() => dispatch({ type: 'spirit/delete', list: 'goals', id: g.id })}><Icon name="close" size={16} /></button>
                </li>
              ))}
            </ul>
          )}
        </Block>
      </div>
      <div className="stack">
        <Block title={t(editingMaterial ? 'spi.matEdit' : 'spi.matNew')}>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              if (!material.title.trim()) return;
              dispatch({ type: 'spirit/save', list: 'materials', item: { ...material, title: material.title.trim(), where: material.where.trim() } });
              setMaterial(blankMaterial());
            }}
          >
            <Field label={t('spi.matTitle')}>{(id) => <input id={id} value={material.title} maxLength={200} onChange={(e) => setMaterial({ ...material, title: e.target.value })} />}</Field>
            <div className="row">
              <Field label={t('spi.matKind')}>
                {(id) => (
                  <select id={id} value={material.kind} onChange={(e) => setMaterial({ ...material, kind: e.target.value as SpiritMaterial['kind'] })}>
                    {KINDS.map((k) => <option key={k} value={k}>{t(`spi.kind.${k}`)}</option>)}
                  </select>
                )}
              </Field>
              <Field label={t('spi.matState')}>
                {(id) => (
                  <select id={id} value={material.state} onChange={(e) => setMaterial({ ...material, state: e.target.value as SpiritMaterial['state'] })}>
                    {STATES.map((k) => <option key={k} value={k}>{t(`spi.state.${k}`)}</option>)}
                  </select>
                )}
              </Field>
            </div>
            <Field label={t('spi.matWhere')} hint={t('spi.matWhereHint')}>{(id) => <input id={id} value={material.where} maxLength={500} onChange={(e) => setMaterial({ ...material, where: e.target.value })} />}</Field>
            <Field label={t('spi.matNote')}>{(id) => <textarea id={id} rows={2} maxLength={2000} value={material.note} onChange={(e) => setMaterial({ ...material, note: e.target.value })} />}</Field>
            <div className="actions">
              <button type="submit" className="button primary">{t('spi.matSave')}</button>
              {editingMaterial && <button type="button" className="button" onClick={() => setMaterial(blankMaterial())}>{t('common.cancel')}</button>}
            </div>
          </form>
          <p className="hint">{t('spi.matHint')}</p>
        </Block>
        <Block title={t('spi.materials')} meta={spirit.materials.length > 0 ? String(spirit.materials.length) : undefined}>
          {spirit.materials.length === 0 ? <p className="muted">{t('spi.materialsEmpty')}</p> : (
            <ul className="rows">
              {spirit.materials.map((m) => {
                const planned = sessions(m.id);
                return (
                  <li key={m.id} className="material">
                    <div className="grow">
                      <strong>{m.title}</strong>
                      <span className="muted">{t(`spi.kind.${m.kind}`)} · {t(`spi.state.${m.state}`)}</span>
                      {m.where && (/^https:\/\/\S+$/.test(m.where) ? <a href={m.where} target="_blank" rel="noopener noreferrer">{m.where}</a> : <span>{m.where}</span>)}
                      {m.note && <span className="clip">{m.note}</span>}
                      {planned.length > 0 && <span className="muted">{t('spi.planned', { dates: planned.map((x) => i18n.date(x.date, { day: 'numeric', month: 'long' })).join(', ') })}</span>}
                      {plan?.id === m.id ? (
                        <div className="plan-form">
                          <Field label={t('spi.planDate')}>{(id) => <input id={id} type="date" value={plan.date} onChange={(e) => setPlan({ ...plan, date: e.target.value, error: '' })} />}</Field>
                          <Field label={t('spi.planMinutes')}>{(id) => <input id={id} type="number" min={10} max={180} step={5} value={plan.minutes} onChange={(e) => setPlan({ ...plan, minutes: e.target.value, error: '' })} />}</Field>
                          {plan.error && <span className="error" role="alert">{plan.error}</span>}
                          <div className="actions">
                            <button type="button" className="button primary small" onClick={() => addSession(m)}>{t('spi.planAdd')}</button>
                            <button type="button" className="button small" onClick={() => setPlan(null)}>{t('common.cancel')}</button>
                          </div>
                        </div>
                      ) : (
                        <div className="actions">
                          <button type="button" className="button small" aria-label={t('spi.planOf', { title: m.title })} onClick={() => setPlan({ id: m.id, date: day, minutes: '30', error: '' })}>{t('spi.plan')}</button>
                        </div>
                      )}
                    </div>
                    <button type="button" className="icon-button" aria-label={t('spi.editOf', { text: m.title })} onClick={() => setMaterial(m)}><Icon name="edit" size={16} /></button>
                    <button type="button" className="icon-button" aria-label={t('month.remove', { text: m.title })} onClick={() => dispatch({ type: 'spirit/delete', list: 'materials', id: m.id })}><Icon name="close" size={16} /></button>
                  </li>
                );
              })}
            </ul>
          )}
        </Block>
      </div>
    </div>
  );
}

export function SpiritView() {
  const { i18n } = useStore();
  const { t } = i18n;
  const [mode, setMode] = useState<Mode>('prayers');
  return (
    <>
      <div className="cal-bar">
        <Segmented label={t('spi.mode')} value={mode} onChange={setMode} options={MODES.map((m) => ({ value: m, label: t(`spi.mode.${m}`) }))} />
      </div>
      {mode === 'prayers' && <Prayers />}
      {mode === 'calendar' && <HijriCalendar />}
      {mode === 'quran' && <Quran />}
      {mode === 'study' && <Study />}
      {mode === 'notes' && <Notes />}
    </>
  );
}
