import { describe, expect, it } from 'vitest';
import surahData from '../content/quran/surahs.json';
import { emptySpirit } from './defaults';
import { hijriDaysBetween, hijriSupported, toHijri } from './hijri';
import { METHODS, nextPrayer, prayerTimes, utcOffsetOn } from './prayer';
import { loadOfficialArabic } from '../content/quran';
import { AYAH_TOTAL, bare, checkOfficialText, findAyahs, findSurahs, parseQuranText, type Surah } from './quran';
import { remindersOn } from './reminders';
import { prayerTimesOn } from './spirit';
import { dataWith } from './testkit';

const surahs = surahData.surahs as unknown as Surah[];
/** Reference times are written as HHMMSS. */
const hm = (text: string) => Number(text.slice(0, 2)) * 60 + Number(text.slice(2, 4)) + Number(text.slice(4, 6)) / 60;
const near = (actual: number | null, expected: string, minutes = 2) => expect(Math.abs((actual ?? -999) - hm(expected))).toBeLessThanOrEqual(minutes);

describe('prayer times from the position of the sun', () => {
  // Reference values come from an independent astronomy library (astral), computed for the same angles.
  const cases = [
    { place: 'Tashkent', lat: 41.2995, lon: 69.2401, zone: 'Asia/Tashkent', date: '2027-01-04', fajr: '060947', sunrise: '074918', noon: '122738', asr1: '144858', asr2: '152558', sunset: '170627', isha: '184027' },
    { place: 'Tashkent', lat: 41.2995, lon: 69.2401, zone: 'Asia/Tashkent', date: '2027-06-21', fajr: '024028', sunrise: '045011', noon: '122442', asr1: '162622', asr2: '174022', sunset: '195921', isha: '215928' },
    { place: 'Mecca', lat: 21.4225, lon: 39.8262, zone: 'Asia/Riyadh', date: '2027-01-04', fajr: '054012', sunrise: '065932', noon: '122518', asr1: '153058', asr2: '161618', sunset: '175131', isha: '190619' },
    { place: 'Mecca', lat: 21.4225, lon: 39.8262, zone: 'Asia/Riyadh', date: '2027-06-21', fajr: '041344', sunrise: '053927', noon: '122221', asr1: '154221', asr2: '170141', sunset: '190526', isha: '202554' },
    { place: 'London', lat: 51.5074, lon: -0.1278, zone: 'Europe/London', date: '2027-01-04', fajr: '060231', sunrise: '080601', noon: '120507', asr1: '134827', asr2: '141847', sunset: '160454', isha: '180147' },
  ];
  for (const c of cases) {
    it(`agrees with the reference for ${c.place} on ${c.date}`, () => {
      const input = { lat: c.lat, lon: c.lon, utcOffset: utcOffsetOn(c.date, c.zone), method: METHODS.mwl, asrFactor: 1 as const };
      const t = prayerTimes(c.date, input);
      near(t.fajr, c.fajr);
      near(t.sunrise, c.sunrise);
      near(t.dhuhr, c.noon);
      near(t.asr, c.asr1);
      near(t.maghrib, c.sunset);
      near(t.isha, c.isha);
      near(prayerTimes(c.date, { ...input, asrFactor: 2 }).asr, c.asr2);
    });
  }

  it('reads the clock offset of a time zone, summer time included', () => {
    expect(utcOffsetOn('2027-01-04', 'Asia/Tashkent')).toBe(300);
    expect(utcOffsetOn('2027-01-04', 'Europe/London')).toBe(0);
    expect(utcOffsetOn('2027-06-21', 'Europe/London')).toBe(60);
  });

  it('says so when the sun never reaches the angle, instead of inventing a time', () => {
    const t = prayerTimes('2027-06-21', { lat: 51.5074, lon: -0.1278, utcOffset: 60, method: METHODS.mwl, asrFactor: 1 });
    expect(t.fajr).toBeNull();
    expect(t.isha).toBeNull();
    near(t.sunrise, '044325');
    near(t.maghrib, '212109');
  });

  it('applies the method, Isha by minutes, and the adjustments made by hand', () => {
    const base = { lat: 41.2995, lon: 69.2401, utcOffset: 300, asrFactor: 1 as const };
    const mwl = prayerTimes('2027-01-04', { ...base, method: METHODS.mwl });
    const isna = prayerTimes('2027-01-04', { ...base, method: METHODS.isna });
    expect(isna.fajr!).toBeGreaterThan(mwl.fajr!);
    expect(isna.isha!).toBeLessThan(mwl.isha!);
    const makkah = prayerTimes('2027-01-04', { ...base, method: METHODS.makkah });
    expect(makkah.isha).toBe(makkah.maghrib! + 90);
    const shifted = prayerTimes('2027-01-04', { ...base, method: METHODS.mwl, adjust: { fajr: -3, maghrib: 2 } });
    expect([shifted.fajr, shifted.maghrib, shifted.dhuhr, shifted.sunrise]).toEqual([mwl.fajr! - 3, mwl.maghrib! + 2, mwl.dhuhr, mwl.sunrise]);
    expect(nextPrayer(mwl, 10 * 60)).toBe('dhuhr');
    expect(nextPrayer(mwl, 23 * 60)).toBeNull();
  });

  it('follows Umm al-Qura: Isha comes 90 minutes after Maghrib, and 120 minutes during Ramadan', () => {
    const spirit = { ...emptySpirit(), place: { name: 'Makkah', lat: 21.4225, lon: 39.8262 }, method: 'makkah' as const };
    const usual = prayerTimesOn(spirit, '2027-01-04', 'Asia/Riyadh');
    expect(usual.isha).toBe(usual.maghrib! + 90);
    // 15 February 2027 falls in Ramadan 1448.
    const ramadan = prayerTimesOn(spirit, '2027-02-15', 'Asia/Riyadh');
    expect(ramadan.isha).toBe(ramadan.maghrib! + 120);
    expect(prayerTimesOn({ ...spirit, method: 'mwl' }, '2027-02-15', 'Asia/Riyadh').isha).not.toBe(ramadan.isha);
  });

  it('reminds only when the person switched reminders on, set a place and kept the prayer', () => {
    const base = dataWith([]);
    const spirit = { ...emptySpirit(), place: { name: 'Tashkent', lat: 41.2995, lon: 69.2401 } };
    const of = (s: typeof spirit) => remindersOn({ ...base, spirit: s }, '2027-01-04', [], () => '', base.settings.notify).filter((r) => r.kind === 'prayer');
    expect(of(spirit)).toEqual([]);
    const on = { ...spirit, remind: { ...spirit.remind, on: true, before: 10, prayers: { ...spirit.remind.prayers, fajr: false } } };
    const list = of(on);
    expect(list.map((r) => r.title)).toEqual(['dhuhr', 'asr', 'maghrib', 'isha']);
    const times = prayerTimesOn(on, '2027-01-04', 'Asia/Tashkent');
    expect(list[0]).toMatchObject({ at: times.dhuhr! - 10, start: times.dhuhr });
    expect(of({ ...on, place: null as never })).toEqual([]);
  });
});

describe('the Hijri calendar', () => {
  it('follows the Umm al-Qura tables and can be shifted by a day', () => {
    expect(hijriSupported).toBe(true);
    expect(toHijri('2027-01-04')).toEqual({ year: 1448, month: 7, day: 26 });
    expect(toHijri('2027-01-04', 1)).toEqual({ year: 1448, month: 7, day: 27 });
    // Months have 29 or 30 days and years follow one another.
    const start = hijriDaysBetween('2027-01-01', '2027-12-31');
    expect(start.map((d) => d.id)).toEqual(['ramadan', 'qadr', 'fitr', 'arafah', 'adha', 'newYear', 'ashura', 'mawlid']);
    expect(start.find((d) => d.id === 'newYear')!.hijri).toEqual({ year: 1449, month: 1, day: 1 });
    expect(start.every((d) => d.date.startsWith('2027-'))).toBe(true);
  });
});

describe('the Quran: catalogue and imported texts', () => {
  const file = (change?: (lines: string[]) => string[]) => {
    const lines = surahs.flatMap((s) => Array.from({ length: s.ayahs }, (_, i) => `${s.n}|${i + 1}|نص ${s.n}:${i + 1}`));
    return [...(change ? change(lines) : lines), '', '# Tanzil Quran Text', '# License: Creative Commons Attribution 3.0'].join('\n');
  };

  it('lists 114 surahs with 6236 ayahs and their names', () => {
    expect(surahs).toHaveLength(114);
    expect(surahs.reduce((sum, s) => sum + s.ayahs, 0)).toBe(AYAH_TOTAL);
    expect(surahs[0]).toMatchObject({ n: 1, ayahs: 7, meccan: true, ru: ['Аль-Фатиха', 'Открывающая Коран'] });
    expect(surahs[1]).toMatchObject({ n: 2, ayahs: 286, meccan: false });
    expect(surahs.every((s) => s.ar && s.en.length === 2 && s.ru.length === 2)).toBe(true);
    expect(surahData.source).toContain('quran-meta');
  });

  it('accepts only a complete text and keeps it word for word, with its licence notice', () => {
    const parsed = parseQuranText(file(), surahs);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.text.ayahs[2]).toHaveLength(286);
    expect(parsed.text.ayahs[1]![0]).toBe('نص 1:1');
    expect(parsed.text.notice).toBe('# Tanzil Quran Text\n# License: Creative Commons Attribution 3.0');
    expect(parseQuranText(file((l) => l.slice(0, 100)), surahs)).toEqual({ ok: false, reason: 'incomplete' });
    expect(parseQuranText(file((l) => l.map((x, i) => (i === 10 ? 'not an ayah' : x))), surahs)).toEqual({ ok: false, reason: 'format', line: 11 });
    // An ayah out of its place is refused: the order of the text is never guessed.
    expect(parseQuranText(file((l) => [l[1]!, l[0]!, ...l.slice(2)]), surahs)).toMatchObject({ ok: false, reason: 'format', line: 1 });
    expect(parseQuranText('', surahs)).toEqual({ ok: false, reason: 'incomplete' });
    // A translation may leave an ayah empty; the Arabic text may not.
    const withGap = file((l) => l.map((x, i) => (i === 3 ? '1|4|' : x)));
    expect(parseQuranText(withGap, surahs, 'translation').ok).toBe(true);
    expect(parseQuranText(withGap, surahs)).toEqual({ ok: false, reason: 'format', line: 4 });
    // Windows line ends and a byte order mark do not get in the way.
    expect(parseQuranText(`\uFEFF${file().replace(/\n/g, '\r\n')}`, surahs).ok).toBe(true);
  });

  it('shows an embedded text only when it is complete and still carries the Tanzil licence block', () => {
    const lines = surahs.flatMap((s) => Array.from({ length: s.ayahs }, (_, i) => `${s.n}|${i + 1}|نص ${s.n}:${i + 1}`)).join('\n');
    const block = ['# PLEASE DO NOT REMOVE OR CHANGE THIS COPYRIGHT BLOCK', '#  Tanzil Quran Text (Uthmani, Version 1.1)', '#  Copyright (C) 2007-2021 Tanzil Project', '#  License: Creative Commons Attribution 3.0', '#  the source (Tanzil Project) and a link to tanzil.net must be given'].join('\n');
    expect(checkOfficialText(`${lines}\n\n${block}`, surahs).ok).toBe(true);
    expect(checkOfficialText(lines, surahs)).toEqual({ ok: false, reason: 'notice' });
    expect(checkOfficialText(`${lines}\n# License: unknown`, surahs)).toEqual({ ok: false, reason: 'notice' });
    expect(checkOfficialText(`${lines.split('\n').slice(5).join('\n')}\n${block}`, surahs).ok).toBe(false);
  });

  it('the build carries either no embedded text or one that passes the check', async () => {
    const raw = await loadOfficialArabic();
    // Until the owner of the project puts the official file in place there is nothing to check.
    if (raw !== null) expect(checkOfficialText(raw, surahs).ok).toBe(true);
    expect(Object.keys(import.meta.glob('../content/quran/tanzil/*.txt')).length).toBeLessThanOrEqual(1);
  });

  it('finds surahs by number and name, and ayahs by a word typed without vowel marks', () => {
    expect(findSurahs(surahs, '36').map((s) => s.n)).toEqual([36]);
    expect(findSurahs(surahs, 'фатиха').map((s) => s.n)).toEqual([1]);
    expect(findSurahs(surahs, 'baqara').map((s) => s.n)).toContain(2);
    expect(findSurahs(surahs, '').length).toBe(114);
    expect(bare('ٱلْحَمْدُ لِلَّهِ')).toBe('الحمد لله');
    const text = { ayahs: [[], ['بِسْمِ ٱللَّهِ', 'ٱلْحَمْدُ لِلَّهِ رَبِّ'], ['الم']], notice: '' };
    expect(findAyahs(text, 'الحمد')).toEqual([{ sura: 1, aya: 2, text: 'ٱلْحَمْدُ لِلَّهِ رَبِّ' }]);
    expect(findAyahs(text, 'ا')).toEqual([]);
  });
});
