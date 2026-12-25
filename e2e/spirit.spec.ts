import { readFileSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { Spirit } from '../src/domain/types';
import { expect, expectNoSidewaysScroll, openCalendar, openView, saved as waitSaved, test } from './support';

const pick = (page: Page, name: string) => page.locator('.segmented label').filter({ hasText: new RegExp(`^${name}$`) }).click();
const block = (page: Page, title: string) => page.locator('.study-block', { has: page.getByRole('heading', { name: title, exact: true }) });
async function openSpirit(page: Page, mode?: string) {
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
  await openView(page, 'Личное');
  await pick(page, 'Духовное');
  if (mode) await pick(page, mode);
}
async function setTashkent(page: Page) {
  const setup = block(page, 'Место и способ расчёта');
  await setup.getByLabel('Выбрать город').selectOption({ label: 'Ташкент' });
  await setup.getByRole('button', { name: 'Сохранить место' }).click();
}
/** What the app has written to the device, read back from its database. */
async function saved(page: Page): Promise<{ spirit: Spirit }> {
  await waitSaved(page);
  const text = await page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open('2027go');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result.transaction('kv').objectStore('kv').get('data');
          request.onsuccess = () => resolve(request.result as string);
          request.onerror = () => reject(request.error);
        };
      }),
  );
  return JSON.parse(text).data ?? JSON.parse(text);
}
const catalogue = JSON.parse(readFileSync('src/content/quran/surahs.json', 'utf8')) as { surahs: { n: number; ayahs: number }[] };
/** A made-up text in the Tanzil file format, with the right number of ayahs: it stands in for a real file in tests. */
const sampleText = (word: string, drop = 0) => {
  const lines = catalogue.surahs.flatMap((s) => Array.from({ length: s.ayahs }, (_, i) => `${s.n}|${i + 1}|${word} ${s.n}:${i + 1}`));
  return Buffer.from([...lines.slice(0, lines.length - drop), '', '# Sample text for tests', '# License: test'].join('\n'), 'utf8');
};
const timeOf = (page: Page, name: string) => block(page, 'Время намазов').locator('.prayer-times li').filter({ hasText: name }).locator('strong');

test('prayer times: a place, a method, the Asr rule, a manual adjustment and the mosque note', async ({ app }) => {
  await openSpirit(app);
  const times = block(app, 'Время намазов');
  await expect(times).toContainText('Укажите место');
  await expect(times).toContainText('Сверьте его с местным расписанием');

  // A wrong latitude is refused with a plain explanation.
  const setup = block(app, 'Место и способ расчёта');
  await setup.getByLabel('Широта').fill('120');
  await setup.getByLabel('Долгота').fill('69');
  await setup.getByRole('button', { name: 'Сохранить место' }).click();
  await expect(setup.getByRole('alert')).toContainText('широта от −90 до 90');

  await setTashkent(app);
  await expect(times.locator('.prayer-times li')).toHaveCount(6);
  for (const [name, time] of [['Фаджр', '06:10'], ['Восход', '07:49'], ['Зухр', '12:28'], ['Аср', '14:49'], ['Магриб', '17:07'], ['Иша', '18:40']] as const) await expect(timeOf(app, name)).toHaveText(time);
  // It is 10:00, so the next prayer is Dhuhr.
  await expect(times.locator('.prayer-times li.next')).toContainText('Зухр');
  await expect(times).toContainText('Asia/Tashkent');

  await setup.getByLabel('Расчёт Асра').selectOption('hanafi');
  await expect(timeOf(app, 'Аср')).toHaveText('15:26');
  await setup.getByLabel('Метод расчёта').selectOption('karachi');
  await expect(timeOf(app, 'Иша')).not.toHaveText('18:40');
  await setup.getByLabel('Метод расчёта').selectOption('custom');
  await setup.getByLabel('Угол для Фаджра, °').fill('15');
  await expect(timeOf(app, 'Фаджр')).not.toHaveText('06:10');
  await setup.getByLabel('Метод расчёта').selectOption('mwl');
  await setup.getByRole('group', { name: 'Поправка вручную, минут' }).getByLabel('Фаджр').fill('3');
  await expect(timeOf(app, 'Фаджр')).toHaveText('06:13');
  // Another day of the year and another time zone give other times.
  await times.getByLabel('Дата').fill('2027-06-21');
  await expect(timeOf(app, 'Магриб')).toHaveText(/^19:5\d|20:0\d$/);
  await setup.getByLabel('Часовой пояс').selectOption('Asia/Almaty');
  await expect(times).toContainText('Asia/Almaty');
  await setup.getByLabel('Часовой пояс').selectOption('Asia/Tashkent');

  const data = await saved(app);
  expect(data.spirit).toMatchObject({ place: { name: 'Ташкент', lat: 41.2995, lon: 69.2401 }, method: 'mwl', asr: 'hanafi', adjust: { fajr: 3 }, remind: { on: false } });
  await expectNoSidewaysScroll(app);
});

test('prayer times appear on the home screen and in the calendar day, and can be taken out of the day', async ({ app }) => {
  await openSpirit(app);
  await openView(app, 'Главная');
  const tile = app.locator('.tile', { has: app.getByRole('heading', { name: 'Время намазов' }) });
  await expect(tile).toContainText('Укажите место');
  await tile.getByRole('button', { name: 'Открыть раздел' }).click();
  await expect(block(app, 'Место и способ расчёта')).toBeVisible();
  await setTashkent(app);

  await openView(app, 'Главная');
  await expect(tile.locator('.prayer-line li')).toHaveCount(5);
  await expect(tile.locator('.prayer-line li.next')).toContainText('Зухр');
  await expect(tile.locator('.prayer-line')).toContainText('12:28');
  await expectNoSidewaysScroll(app);

  await openCalendar(app, 'День');
  const inDay = app.locator('.slot', { has: app.getByRole('heading', { name: 'Время намазов' }) });
  await expect(inDay.locator('.prayer-line li')).toHaveCount(5);
  await expectNoSidewaysScroll(app);

  await openView(app, 'Личное');
  await block(app, 'Напоминания и календарь').getByLabel('Показывать время намазов в дне календаря').uncheck();
  await openCalendar(app, 'День');
  await expect(inDay).toHaveCount(0);
});

test('a prayer reminder is silent, off by default and follows the chosen prayers', async ({ app }) => {
  await openSpirit(app);
  await setTashkent(app);
  const remind = block(app, 'Напоминания и календарь');
  await expect(remind.getByLabel('Напоминать о намазах')).not.toBeChecked();
  await expect(remind.getByLabel('За сколько минут')).toBeDisabled();
  await app.clock.fastForward('02:19:00');
  await expect(app.locator('.toast')).toHaveCount(0);

  await remind.getByLabel('Напоминать о намазах').check();
  await remind.getByLabel('За сколько минут').fill('15');
  await remind.getByLabel('Аср').uncheck();
  const toast = app.locator('.toast');
  await expect(toast).toContainText('Через 9 мин: Зухр');
  await toast.getByRole('button', { name: 'Закрыть' }).click();
  await expect(toast).toHaveCount(0);
  expect((await saved(app)).spirit.remind).toMatchObject({ on: true, before: 15, prayers: { asr: false, dhuhr: true } });
  await expect(app.locator('audio, video')).toHaveCount(0);
});

test('the Hijri calendar shows today, the days of the year and a date adjustment', async ({ app }) => {
  await openSpirit(app, 'Календарь');
  const today = block(app, 'Сегодня по хиджре');
  await expect(today.locator('.pacer')).toHaveText('26 Раджаб 1448');
  await expect(today).toContainText('местные даты могут отличаться');
  const days = block(app, 'Дни исламского календаря в 2027 году');
  await expect(days.locator('.rows > li')).toHaveCount(8);
  await expect(days.locator('.rows > li').first()).toContainText('Начало Рамадана');
  await expect(days).toContainText('Курбан-байрам');
  await expect(days).toContainText('1 Мухаррам 1449');
  await today.getByLabel('Поправка дат').selectOption('1');
  await expect(today.locator('.pacer')).toHaveText('27 Раджаб 1448');
  expect((await saved(app)).spirit.hijriShift).toBe(1);
  await expectNoSidewaysScroll(app);
});

test('the Quran: 114 surahs, a reading place, bookmarks, imported texts, search and offline reading after a reload', async ({ app }) => {
  await openSpirit(app, 'Коран');
  const list = block(app, '114 сур');
  await expect(list.locator('.surahs > li')).toHaveCount(114);
  await expect(block(app, 'Чтение')).toContainText('Откройте суру');
  await list.getByRole('searchbox').fill('фатиха');
  await expect(list.locator('.surahs > li')).toHaveCount(1);
  await list.getByRole('button', { name: 'Открыть суру 1: Аль-Фатиха' }).click();

  // Without a text the surah still has its ayahs to mark.
  const surah = app.locator('article.article');
  await expect(surah.getByRole('heading', { level: 2 })).toHaveText('Аль-Фатиха');
  await expect(surah).toContainText('Текст не добавлен');
  await expect(surah.locator('.ayahs > li')).toHaveCount(7);
  await surah.getByRole('button', { name: 'Запомнить место чтения: 1:5', exact: true }).click();
  await surah.getByRole('button', { name: 'Добавить в закладки: 1:2', exact: true }).click();
  await expect(surah.getByRole('button', { name: 'Убрать из закладок: 1:2', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await surah.getByRole('button', { name: 'Следующая сура' }).click();
  await expect(surah.getByRole('heading', { level: 2 })).toHaveText('Аль-Бакара');
  await expect(surah.locator('.ayahs > li')).toHaveCount(40);
  await surah.getByRole('button', { name: /Показать ещё/ }).click();
  await expect(surah.locator('.ayahs > li')).toHaveCount(80);
  await expectNoSidewaysScroll(app);
  await surah.getByRole('button', { name: 'К списку сур' }).click();
  await expect(block(app, 'Чтение')).toContainText('Вы остановились на 1:5 — Аль-Фатиха');

  // A broken file is refused; a complete one is kept as it is.
  const texts = block(app, 'Тексты');
  await texts.getByLabel('Добавить арабский текст').setInputFiles({ name: 'broken.txt', mimeType: 'text/plain', buffer: sampleText('نص', 20) });
  await expect(texts.getByRole('alert')).toContainText('не все 6236 аятов');
  await texts.getByLabel('Добавить арабский текст').setInputFiles({ name: 'quran-sample.txt', mimeType: 'text/plain', buffer: sampleText('نَصٌّ') });
  await expect(texts.getByRole('status')).toContainText('Текст «quran-sample» добавлен');
  await texts.getByLabel('Добавить перевод').setInputFiles({ name: 'perevod.txt', mimeType: 'text/plain', buffer: sampleText('Перевод аята') });
  await expect(texts.locator('.rows > li')).toHaveCount(2);
  await expect(texts).toContainText('только те переводы, которые вам разрешено использовать');

  // Search looks through the texts too: Arabic is found without vowel marks.
  await list.getByRole('searchbox').fill('نص 2:255');
  await expect(list.getByRole('button', { name: 'Открыть аят 2:255' })).toBeVisible();
  await list.getByRole('searchbox').fill('перевод аята 36:1');
  await list.getByRole('button', { name: 'Открыть аят 36:1' }).first().click();
  await expect(surah.getByRole('heading', { level: 2 })).toHaveText('Йа, син');
  await expect(surah.locator('.ayah-ar').first()).toHaveText('نَصٌّ 36:1');
  await expect(surah.locator('.ayah-ar').first()).toHaveAttribute('dir', 'rtl');
  await expect(surah.locator('.ayahs > li').first()).toContainText('Перевод аята 36:1');
  await surah.locator('summary', { hasText: 'Источник и лицензия текста' }).click();
  await expect(surah.locator('.notice-text')).toContainText('# License: test');
  await expectNoSidewaysScroll(app);

  // The texts live on the device: after a reload they are there without a new import,
  // and reading goes on with the network cut off. (Opening the app itself without a network
  // needs the installable version, which is a later stage.)
  await waitSaved(app);
  await app.reload();
  await openView(app, 'Личное');
  await pick(app, 'Духовное');
  await pick(app, 'Коран');
  await block(app, 'Чтение').getByRole('button', { name: 'Продолжить чтение' }).click();
  await expect(surah.locator('.ayahs > li.here')).toContainText('1:5');
  await expect(surah.locator('.ayahs > li.here .ayah-ar')).toHaveText('نَصٌّ 1:5');
  await app.evaluate(() => document.fonts.ready);
  await app.context().setOffline(true);
  await surah.getByRole('button', { name: 'Следующая сура' }).click();
  await expect(surah.locator('.ayah-ar').first()).toHaveText('نَصٌّ 2:1');
  await expect(surah.locator('.ayahs > li').first()).toContainText('Перевод аята 2:1');
  await app.context().setOffline(false);

  // Removing a text removes the file as well.
  await surah.getByRole('button', { name: 'К списку сур' }).click();
  await texts.getByRole('button', { name: 'Убрать: perevod' }).click();
  await expect(texts.locator('.rows > li')).toHaveCount(1);
  const data = await saved(app);
  expect(data.spirit.texts).toHaveLength(1);
  expect(data.spirit.texts[0]).toMatchObject({ kind: 'arabic', name: 'quran-sample' });
  expect(data.spirit.last).toMatchObject({ sura: 1, aya: 5 });
  expect(JSON.stringify(data)).not.toContain('نَصٌّ 1:1');

  // If the file itself is gone (another device, cleared storage), the app says so instead of showing an empty page.
  await app.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('2027go');
        open.onsuccess = () => {
          const tx = open.result.transaction('files', 'readwrite');
          tx.objectStore('files').clear();
          tx.oncomplete = () => resolve();
        };
      }),
  );
  await app.reload();
  await openView(app, 'Личное');
  await pick(app, 'Духовное');
  await pick(app, 'Коран');
  await expect(texts.locator('.rows > li')).toContainText('файла нет на этом устройстве');
  await expect(texts).toContainText('входят в файл резервной копии');
});

test('added texts travel in the backup file and come back, word for word, after everything is erased', async ({ app }, testInfo) => {
  await openSpirit(app, 'Коран');
  const texts = block(app, 'Тексты');
  const arabic = sampleText('نَصٌّ');
  await texts.getByLabel('Добавить арабский текст').setInputFiles({ name: 'quran-sample.txt', mimeType: 'text/plain', buffer: arabic });
  await expect(texts.getByRole('status')).toContainText('Текст «quran-sample» добавлен');
  await texts.getByLabel('Добавить перевод').setInputFiles({ name: 'perevod.txt', mimeType: 'text/plain', buffer: sampleText('Перевод аята') });
  await expect(texts.locator('.rows > li')).toHaveCount(2);
  await block(app, '114 сур').getByRole('button', { name: 'Открыть суру 1: Аль-Фатиха' }).click();
  await app.locator('article.article').getByRole('button', { name: 'Запомнить место чтения: 1:4', exact: true }).click();

  await waitSaved(app);
  await openView(app, 'Настройки');
  const download = app.waitForEvent('download');
  await app.getByRole('button', { name: 'Сохранить копию в файл' }).click();
  const file = testInfo.outputPath('backup.json');
  await (await download).saveAs(file);
  const backup = JSON.parse(readFileSync(file, 'utf8')) as { data: { spirit: Spirit }; texts: Record<string, string> };
  const arabicId = backup.data.spirit.texts.find((x) => x.kind === 'arabic')!.id;
  // The file holds the text exactly as it was added.
  expect(backup.texts[arabicId]).toBe(arabic.toString('utf8'));
  expect(Object.keys(backup.texts)).toHaveLength(2);

  await app.getByRole('button', { name: 'Стереть все данные' }).click();
  await app.getByRole('button', { name: 'Да, стереть всё' }).click();
  await expect(app.getByRole('heading', { level: 1, name: 'Настроим 2027 под вас' })).toBeVisible();
  await app.locator('input[type=file]').setInputFiles(file);

  await openView(app, 'Личное');
  await pick(app, 'Духовное');
  await pick(app, 'Коран');
  await expect(texts.locator('.rows > li')).toHaveCount(2);
  await expect(texts).not.toContainText('файла нет на этом устройстве');
  await block(app, 'Чтение').getByRole('button', { name: 'Продолжить чтение' }).click();
  const surah = app.locator('article.article');
  await expect(surah.locator('.ayahs > li.here')).toContainText('1:4');
  await expect(surah.locator('.ayahs > li.here .ayah-ar')).toHaveText('نَصٌّ 1:4');
  await expect(surah.locator('.ayahs > li.here')).toContainText('Перевод аята 1:4');
  await surah.locator('summary', { hasText: 'Источник и лицензия текста' }).click();
  await expect(surah.locator('.notice-text')).toContainText('# License: test');

  // Restoring over existing data asks first and says that the texts come along; a damaged text is refused.
  const damaged = { ...backup, texts: { ...backup.texts, [arabicId]: 'not a text' } };
  const bad = testInfo.outputPath('damaged.json');
  writeFileSync(bad, JSON.stringify(damaged));
  await openView(app, 'Настройки');
  await app.locator('input[type=file][accept*="json"]').first().setInputFiles(bad);
  await expect(app.locator('.confirm')).toContainText('добавленные тексты Корана: 2 из 2');
  await app.getByRole('button', { name: 'Заменить текущие данные' }).click();
  await expect(app.getByRole('status').filter({ hasText: 'не прошли проверку' })).toBeVisible();
  // The refused text is marked in the list; the translation is still there.
  await openView(app, 'Личное');
  await pick(app, 'Коран');
  await expect(texts.locator('.rows > li').filter({ hasText: 'quran-sample' })).toContainText('Арабский текст');
});

test('notes and bookmarks are private records without scores; the section can be hidden', async ({ app }) => {
  await openSpirit(app, 'Коран');
  await block(app, '114 сур').getByRole('button', { name: 'Открыть суру 36: Йа, син' }).click();
  await app.locator('article.article').getByRole('button', { name: 'Добавить в закладки: 36:1', exact: true }).click();
  await pick(app, 'Заметки и закладки');
  const marks = block(app, 'Закладки');
  await expect(marks.locator('.rows > li')).toContainText('36:1 · Йа, син');
  await marks.getByLabel('Заметка к закладке 36:1').fill('Вернуться вечером');
  const form = block(app, 'Новая заметка или размышление');
  await form.getByLabel('Заголовок').fill('Мысли после чтения');
  await form.getByLabel('Текст').fill('Записать, что запомнилось.');
  await form.getByRole('button', { name: 'Сохранить заметку' }).click();
  await expect(block(app, 'Личные заметки').locator('.rows > li')).toContainText('Мысли после чтения');
  await expect(form).toContainText('хранятся только на этом устройстве');
  const data = await saved(app);
  expect(data.spirit.bookmarks[0]).toMatchObject({ sura: 36, aya: 1, note: 'Вернуться вечером' });
  expect(data.spirit.notes[0]).toMatchObject({ title: 'Мысли после чтения' });

  // A note can be opened, changed and removed; a second bookmark can be removed from the list.
  const notes = block(app, 'Личные заметки');
  await notes.getByRole('button', { name: 'Открыть заметку: Мысли после чтения' }).click();
  const editor = block(app, 'Заметка');
  await editor.getByLabel('Заголовок').fill('Мысли вечером');
  await editor.getByRole('button', { name: 'Сохранить заметку' }).click();
  await expect(notes.locator('.rows > li')).toContainText('Мысли вечером');
  await form.getByLabel('Заголовок').fill('Лишняя заметка');
  await form.getByRole('button', { name: 'Сохранить заметку' }).click();
  await notes.getByRole('button', { name: 'Убрать: Лишняя заметка' }).click();
  await expect(notes.locator('.rows > li')).toHaveCount(1);
  await pick(app, 'Коран');
  await block(app, '114 сур').getByRole('button', { name: 'Открыть суру 36: Йа, син' }).click();
  const page36 = app.locator('article.article');
  await page36.getByRole('button', { name: 'Добавить в закладки: 36:2', exact: true }).click();
  await page36.getByRole('button', { name: 'Убрать из закладок: 36:2', exact: true }).click();
  await page36.getByRole('button', { name: 'Добавить в закладки: 36:3', exact: true }).click();
  await page36.getByRole('button', { name: 'Предыдущая сура' }).click();
  await expect(page36.getByRole('heading', { level: 2 })).toHaveText('Фатыр');
  await pick(app, 'Заметки и закладки');
  await expect(marks.locator('.rows > li')).toHaveCount(2);
  await marks.getByRole('button', { name: 'Убрать: 36:3' }).click();
  await expect(marks.locator('.rows > li')).toHaveCount(1);

  // Nothing in the section counts, ranks or penalises religious practice.
  for (const mode of ['Намазы', 'Календарь', 'Коран', 'Цели и материалы', 'Заметки и закладки']) {
    await pick(app, mode);
    await expect(app.locator('.study-view')).not.toContainText(/серия|штраф|рейтинг|очк|балл|уровень|пропущен|выполнено \d/i);
  }
  await expectNoSidewaysScroll(app);

  await openView(app, 'Настройки');
  await app.locator('.panel', { has: app.getByRole('heading', { name: 'Разделы', exact: true }) }).getByLabel('Духовное').uncheck();
  await openView(app, 'Личное');
  await expect(app.locator('.segmented label').filter({ hasText: /^Духовное$/ })).toHaveCount(0);
  await openView(app, 'Главная');
  await expect(app.getByRole('heading', { name: 'Время намазов' })).toHaveCount(0);
  expect((await saved(app)).spirit.bookmarks).toHaveLength(1);
});

test('aims and study materials: private lists, and a study session goes into the schedule only when the day has room', async ({ app }) => {
  await openSpirit(app, 'Цели и материалы');
  const aimForm = block(app, 'Новая цель');
  await aimForm.getByLabel('Чего хочется достичь').fill('Читать вдумчиво каждый вечер');
  await aimForm.getByRole('button', { name: 'Сохранить цель' }).click();
  const aims = block(app, 'Духовные цели');
  await expect(aims.locator('.rows > li')).toContainText('Читать вдумчиво каждый вечер');
  await aims.getByLabel('Считаю достигнутой: Читать вдумчиво каждый вечер').check();
  await expect(aimForm).toContainText('не оценивает');

  const form = block(app, 'Новый материал');
  await form.getByLabel('Название').fill('Книга по сире');
  await form.getByLabel('Вид').selectOption('book');
  await form.getByLabel('Где найти').fill('Библиотека мечети');
  await form.getByRole('button', { name: 'Сохранить материал' }).click();
  const list = block(app, 'Материалы и план изучения');
  await expect(list.locator('.rows > li')).toContainText('Книга · хочу изучить');
  await expect(list.locator('.rows > li')).toContainText('Библиотека мечети');

  // A session longer than the free time of the day is refused, with a plain reason.
  await list.getByRole('button', { name: 'Запланировать занятие: Книга по сире' }).click();
  await list.getByLabel('Минут').fill('5');
  await list.getByRole('button', { name: 'Добавить в расписание' }).click();
  await expect(list.getByRole('alert')).toContainText('от 10 до 180 минут');
  await list.getByLabel('День').fill('2027-01-06');
  await list.getByLabel('Минут').fill('40');
  await list.getByRole('button', { name: 'Добавить в расписание' }).click();
  await expect(list.locator('.rows > li')).toContainText('В расписании: 6 января');
  for (let i = 0; i < 12; i++) {
    await list.getByRole('button', { name: 'Запланировать занятие: Книга по сире' }).click();
    await list.getByLabel('День').fill('2027-01-06');
    await list.getByLabel('Минут').fill('180');
    await list.getByRole('button', { name: 'Добавить в расписание' }).click();
    if (await list.getByRole('alert').isVisible()) break;
  }
  await expect(list.getByRole('alert')).toContainText('не хватает свободного времени');
  await list.getByRole('button', { name: 'Отмена' }).click();

  const data = await saved(app);
  expect(data.spirit.goals[0]).toMatchObject({ text: 'Читать вдумчиво каждый вечер', reached: true });
  expect(data.spirit.materials[0]).toMatchObject({ title: 'Книга по сире', kind: 'book', where: 'Библиотека мечети', state: 'planned' });
  await expectNoSidewaysScroll(app);

  // Aims and materials can be changed and removed; a web address in "where" opens only as a safe link.
  await aims.getByRole('button', { name: 'Изменить: Читать вдумчиво каждый вечер' }).click();
  const aimEditor = block(app, 'Цель');
  await aimEditor.getByLabel('Чего хочется достичь').fill('Читать вдумчиво');
  await aimEditor.getByRole('button', { name: 'Сохранить цель' }).click();
  await expect(aims.locator('.rows > li')).toContainText('Читать вдумчиво');
  await aimForm.getByLabel('Чего хочется достичь').fill('Лишняя цель');
  await aimForm.getByRole('button', { name: 'Сохранить цель' }).click();
  await aims.getByRole('button', { name: 'Убрать: Лишняя цель' }).click();
  await expect(aims.locator('.rows > li')).toHaveCount(1);
  await list.getByRole('button', { name: 'Изменить: Книга по сире' }).click();
  const editor = block(app, 'Материал');
  await editor.getByLabel('Состояние').selectOption('current');
  await editor.getByLabel('Где найти').fill('https://example.org/book');
  await editor.getByRole('button', { name: 'Сохранить материал' }).click();
  await expect(list.locator('.rows > li')).toContainText('Книга · изучаю');
  await expect(list.getByRole('link', { name: 'https://example.org/book' })).toHaveAttribute('rel', 'noopener noreferrer');
  await form.getByLabel('Название').fill('Лишний материал');
  await form.getByRole('button', { name: 'Сохранить материал' }).click();
  await list.getByRole('button', { name: 'Убрать: Лишний материал' }).click();
  await expect(list.locator('.rows > li')).toHaveCount(1);

  // The session is an ordinary task of that day in the calendar.
  await app.goto('/#/calendar/2027-01-06/day');
  await expect(app.getByText('Изучение: Книга по сире').first()).toBeVisible();
});

test('the spiritual centre fits every width from 320 to 3840 px', async ({ app }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'widths are set by hand');
  await openSpirit(app);
  await setTashkent(app);
  for (const width of [320, 390, 768, 1440, 3840]) {
    await app.setViewportSize({ width, height: 900 });
    await openView(app, 'Личное');
    for (const mode of ['Намазы', 'Календарь', 'Коран', 'Цели и материалы', 'Заметки и закладки']) {
      await pick(app, mode);
      await expectNoSidewaysScroll(app);
    }
    await pick(app, 'Коран');
    await block(app, '114 сур').getByRole('button', { name: /Открыть суру 2:/ }).click();
    await expectNoSidewaysScroll(app);
    await app.locator('article.article').getByRole('button', { name: 'К списку сур' }).click();
    await openView(app, 'Главная');
    await expect(app.locator('.prayer-line li')).toHaveCount(5);
    await expectNoSidewaysScroll(app);
    await openCalendar(app, 'День');
    await expectNoSidewaysScroll(app);
  }
});
