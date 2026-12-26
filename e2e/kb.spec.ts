import type { Page } from '@playwright/test';
import { makeEpub, makePdf, TEXT_BOOK } from './files';
import { expect, expectNoSidewaysScroll, openView, saved, test } from './support';

const pick = (page: Page, name: string | RegExp) => page.locator('.segmented label').filter({ hasText: name }).click();
const block = (page: Page, title: string) => page.locator('.study-block', { has: page.getByRole('heading', { name: title, exact: true }) });
const skip = (page: Page) => page.getByRole('button', { name: 'Пропустить настройку' }).click();
const card = (page: Page, title: string) => page.locator('.goals > li', { has: page.getByRole('heading', { name: title, exact: true }) });

async function addFile(page: Page, name: string, buffer: Buffer, mimeType: string) {
  await page.getByLabel('Файл PDF, EPUB, TXT или сохранённая страница').setInputFiles({ name, mimeType, buffer });
}
async function library(page: Page) {
  await skip(page);
  await openView(page, 'Знания');
}
/** Selects the words inside the reader's text, the way a person does with the mouse or a finger. */
async function select(page: Page, words: string) {
  await page.locator('.reader-text').evaluate((root, text) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = (node.nodeValue ?? '').indexOf(text);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + text.length);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return;
    }
    throw new Error(`text not found: ${text}`);
  }, words);
}

test('a text file is added, read from where the person stopped, bookmarked, quoted and found by search', async ({ app }) => {
  await library(app);
  await expect(app.getByRole('heading', { name: 'Библиотека пуста' })).toBeVisible();
  await expect(app.locator('.kb-view')).toContainText('Приложение ничего не скачивает из сети');
  await addFile(app, 'Дневник внимания.txt', Buffer.from(TEXT_BOOK, 'utf8'), 'text/plain');
  const form = block(app, 'Новый материал');
  await expect(form).toContainText('В тексте частей: 2');
  await expect(form.getByLabel('Название')).toHaveValue('Дневник внимания');
  await form.getByLabel('Автор').fill('Я сам');
  await form.getByLabel('Категория').fill('Саморазвитие');
  await form.getByLabel('Теги').fill('внимание, отдых');
  await form.getByLabel('Откуда материал').fill('мои записи');
  await form.getByRole('button', { name: 'Добавить в библиотеку' }).click();
  await expect(app.getByRole('status').filter({ hasText: 'Материал добавлен' })).toBeVisible();
  const book = card(app, 'Дневник внимания');
  await expect(book).toContainText('Текст · Я сам · Саморазвитие');
  await expect(book).toContainText('#внимание');
  await expect(book.getByLabel('Состояние')).toHaveValue('planned');

  await book.getByRole('button', { name: 'Читать: Дневник внимания' }).click();
  await expect(app.getByRole('heading', { name: 'Дневник внимания', level: 1 })).toBeVisible();
  const text = app.locator('.reader-text');
  await expect(text).toContainText('Внимание — редкая вещь');
  await expect(text.locator('h3')).toHaveText('Глава 1');
  await app.getByRole('button', { name: 'Дальше' }).click();
  await expect(text).toContainText('Отдых — часть работы');
  await expect(app.getByLabel('Часть из 2')).toHaveValue('2');

  // A quote needs a selection first; then it keeps the words and the place.
  await app.getByRole('button', { name: 'Цитата из выделенного' }).click();
  await expect(app.getByRole('status').filter({ hasText: 'Сначала выделите текст' })).toBeVisible();
  await select(app, 'Отдых — часть работы, а не награда за неё.');
  await app.getByRole('button', { name: 'Цитата из выделенного' }).click();
  const quote = block(app, 'Новая цитата');
  await expect(quote.getByLabel('Текст цитаты')).toHaveValue('Отдых — часть работы, а не награда за неё.');
  await quote.getByLabel('Своя пометка').fill('Про восстановление');
  await quote.getByRole('button', { name: 'Сохранить цитату' }).click();
  await expect(block(app, 'Цитаты из этого материала')).toContainText('Отдых — часть работы');

  await app.getByRole('button', { name: 'Закладка здесь' }).click();
  await app.getByLabel('Подпись закладки').fill('Про отдых');
  await app.getByRole('button', { name: 'Поставить закладку' }).click();
  await expect(block(app, 'Закладки')).toContainText('Про отдых');

  // Search inside the material leads to the place.
  await app.getByRole('button', { name: 'Назад', exact: true }).click();
  const find = block(app, 'Поиск в этом материале');
  await find.getByLabel('Что найти').fill('итог дня');
  await find.getByRole('button', { name: /Глава 2/ }).click();
  await expect(text).toContainText('Вечером подводят итог дня');
  await app.getByRole('button', { name: 'Отметить прочитанным' }).click();
  await expect(app.getByText('Прочитано.', { exact: true })).toBeVisible();

  // After a restart the material, its place, the bookmark and the quote are all there.
  await saved(app);
  await app.reload();
  await openView(app, 'Знания');
  await expect(card(app, 'Дневник внимания').getByLabel('Состояние')).toHaveValue('done');
  await app.getByLabel('Поиск по базе знаний').fill('редкая вещь');
  const results = block(app, 'Найдено');
  await expect(results).toContainText('Текст материала');
  await results.getByRole('button', { name: /Дневник внимания/ }).first().click();
  await expect(app.locator('.reader-text')).toContainText('Внимание — редкая вещь');
  await block(app, 'Закладки').getByRole('button', { name: /^Про отдых/ }).click();
  await expect(app.locator('.reader-text')).toContainText('Отдых — часть работы');
  await app.getByRole('button', { name: 'К библиотеке' }).click();
  await pick(app, /^Цитаты$/);
  const kept = app.locator('.goals > li').filter({ hasText: 'Отдых — часть работы' });
  await expect(kept).toContainText('Дневник внимания · место 2');
  await expect(kept).toContainText('Про восстановление');
  await kept.getByRole('button', { name: 'Открыть в материале' }).click();
  await expect(app.locator('.reader-text')).toContainText('Отдых — часть работы');
});

test('an EPUB book is read with its chapters and pictures; nothing in it runs or loads from outside; a protected book is refused', async ({ app }) => {
  await library(app);
  await addFile(app, 'book.epub', await makeEpub(), 'application/epub+zip');
  const form = block(app, 'Новый материал');
  await expect(form.getByLabel('Название')).toHaveValue('Путь воина');
  await expect(form.getByLabel('Автор')).toHaveValue('Мастер Оку');
  await form.getByRole('button', { name: 'Добавить в библиотеку' }).click();
  await card(app, 'Путь воина').getByRole('button', { name: 'Читать: Путь воина' }).click();
  const text = app.locator('.reader-text');
  await expect(text.locator('h3')).toHaveText('Начало пути');
  await expect(text).toContainText('Терпение важнее силы.');
  await expect(text).toContainText('Дыхание ведёт движение.');
  // The picture from inside the book is shown from the device; the one from another site is not there at all.
  const pictures = text.locator('img');
  await expect(pictures).toHaveCount(1);
  await expect(pictures).toHaveAttribute('alt', 'Схема стойки');
  expect(await pictures.getAttribute('src')).toMatch(/^blob:/);
  // Nothing from the book ran: the script did not change the page, and no markup of the book reached it.
  await text.getByText('Дыхание ведёт движение.').click();
  expect(await app.title()).toBe('2027');
  expect(await text.locator('script, [onclick], iframe').count()).toBe(0);
  await app.getByLabel('Оглавление').selectOption({ label: '2. Равновесие' });
  await expect(text.locator('blockquote')).toHaveText('Упал семь раз — встань восемь.');
  await app.getByRole('button', { name: 'К библиотеке' }).click();

  await addFile(app, 'locked.epub', await makeEpub({ locked: true }), 'application/epub+zip');
  await expect(app.getByRole('alert')).toContainText('защищена от копирования');
  await addFile(app, 'song.mp3', Buffer.from('ID3'), 'audio/mpeg');
  await expect(app.getByRole('alert')).toContainText('Этот вид файлов не открывается');
  await addFile(app, 'broken.epub', Buffer.from('not a zip at all, just some bytes'), 'application/epub+zip');
  await expect(app.getByRole('alert')).toContainText('не удалось прочитать');
  await expect(app.locator('.goals > li')).toHaveCount(1);
});

test('a PDF is shown page by page and as text; its text is searched and quoted', async ({ app }) => {
  await library(app);
  await addFile(app, 'Physics notes.pdf', makePdf(['Energy is conserved', 'Momentum is conserved too']), 'application/pdf');
  const form = block(app, 'Новый материал');
  await expect(form).toContainText('В файле страниц: 2');
  await form.getByRole('button', { name: 'Добавить в библиотеку' }).click();
  const book = card(app, 'Physics notes');
  await expect(book).toContainText('PDF');
  await expect(book).toContainText('страниц: 2');
  await book.getByRole('button', { name: 'Читать: Physics notes' }).click();

  // The page is drawn: the picture has a size and is not blank.
  const canvas = app.getByRole('img', { name: 'Страница 1: Physics notes' });
  await expect(canvas).toBeVisible();
  await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => {
    const ctx = el.getContext('2d');
    if (!ctx || el.width === 0) return 0;
    const pixels = ctx.getImageData(0, 0, el.width, el.height).data;
    let dark = 0;
    for (let i = 0; i < pixels.length; i += 4) if ((pixels[i] ?? 255) < 128 && (pixels[i + 3] ?? 0) > 0) dark++;
    return dark;
  })).toBeGreaterThan(50);
  await expectNoSidewaysScroll(app);

  await app.getByRole('button', { name: 'Цитата из выделенного' }).click();
  await expect(app.getByRole('status').filter({ hasText: 'Переключитесь на «Текст»' })).toBeVisible();
  await pick(app, /^Текст$/);
  await expect(app.locator('.reader-text')).toHaveText('Energy is conserved');

  const find = block(app, 'Поиск в этом материале');
  await find.getByLabel('Что найти').fill('momentum');
  await find.getByRole('button', { name: /Страница 2/ }).click();
  await expect(app.locator('.reader-text')).toHaveText('Momentum is conserved too');
  await select(app, 'Momentum is conserved');
  await app.getByRole('button', { name: 'Цитата из выделенного' }).click();
  await block(app, 'Новая цитата').getByRole('button', { name: 'Сохранить цитату' }).click();
  await expect(block(app, 'Цитаты из этого материала')).toContainText('Momentum is conserved');

  // After a restart the PDF opens on the page where the person stopped.
  await saved(app);
  await app.reload();
  await openView(app, 'Знания');
  await card(app, 'Physics notes').getByRole('button', { name: 'Читать: Physics notes' }).click();
  await expect(app.getByRole('img', { name: 'Страница 2: Physics notes' })).toBeVisible();
  await expect(app.getByLabel('Страница из 2')).toHaveValue('2');
});

test('an article is saved from pasted text, a paper book is tracked by pages, and the library is filtered', async ({ app }) => {
  await library(app);
  await app.getByRole('button', { name: 'Сохранить статью' }).click();
  const article = block(app, 'Сохранить статью');
  await article.getByRole('button', { name: 'Добавить в библиотеку' }).click();
  await expect(article.getByRole('alert')).toHaveText('Укажите название.');
  await article.getByLabel('Название').fill('Как учить слова');
  await article.getByRole('button', { name: 'Добавить в библиотеку' }).click();
  await expect(article.getByRole('alert')).toHaveText('Вставьте текст статьи.');
  await article.getByLabel('Текст статьи').fill('Учите слова понемногу и каждый раз в новом предложении.\n\nПовторяйте через растущие промежутки.');
  await article.getByLabel('Категория').fill('Английский');
  await article.getByLabel('Откуда материал').fill('блог преподавателя');
  await article.getByRole('button', { name: 'Добавить в библиотеку' }).click();
  await expect(card(app, 'Как учить слова')).toContainText('Статья · Английский');
  await expect(card(app, 'Как учить слова')).toContainText('Источник: блог преподавателя');

  await app.getByRole('button', { name: 'Книга без файла' }).click();
  const paper = block(app, 'Книга без файла');
  await paper.getByLabel('Название').fill('Мастер и Маргарита');
  await paper.getByLabel('Страниц в книге').fill('400');
  await paper.getByLabel('Категория').fill('Литература');
  await paper.getByRole('button', { name: 'Добавить в библиотеку' }).click();
  const novel = card(app, 'Мастер и Маргарита');
  await expect(novel.getByRole('button', { name: /Читать/ })).toHaveCount(0);
  await novel.getByLabel('Сейчас на странице').fill('100');
  await expect(novel.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
  await expect(novel.getByLabel('Состояние')).toHaveValue('reading');

  await app.getByLabel('Категория', { exact: true }).last().selectOption('Литература');
  await expect(app.locator('.goals > li')).toHaveCount(1);
  await app.getByLabel('Показать').selectOption('planned');
  await expect(app.getByText('Под этот отбор ничего не подходит.')).toBeVisible();
  await app.getByLabel('Показать').selectOption('all');
  await app.getByLabel('Категория', { exact: true }).last().selectOption('');
  await expect(app.locator('.goals > li')).toHaveCount(2);

  // Deleting a material asks first and keeps the words taken from it.
  await card(app, 'Как учить слова').getByRole('button', { name: 'Читать: Как учить слова' }).click();
  await select(app, 'Повторяйте через растущие промежутки.');
  await app.getByRole('button', { name: 'Цитата из выделенного' }).click();
  await block(app, 'Новая цитата').getByRole('button', { name: 'Сохранить цитату' }).click();
  await app.getByRole('button', { name: 'К библиотеке' }).click();
  await card(app, 'Как учить слова').getByRole('button', { name: 'Удалить: Как учить слова' }).click();
  await card(app, 'Как учить слова').getByRole('button', { name: 'Да, удалить' }).click();
  await expect(app.locator('.goals > li')).toHaveCount(1);
  await pick(app, /^Цитаты$/);
  await expect(app.locator('.goals > li')).toContainText('Повторяйте через растущие промежутки.');
  await expect(app.locator('.goals > li')).toContainText('Материал не указан');
});

test('notes link to each other, show what links to them and follow a rename; a summary belongs to its material', async ({ app }) => {
  await library(app);
  await pick(app, /^Заметки$/);
  await expect(app.getByRole('heading', { name: 'Заметок пока нет' })).toBeVisible();
  const add = async (title: string, body: string) => {
    await app.getByRole('button', { name: 'Новая заметка' }).click();
    const form = block(app, 'Новая заметка');
    await form.getByLabel('Название').fill(title);
    await form.getByLabel('Текст').fill(body);
    await form.getByRole('button', { name: 'Сохранить заметку' }).click();
    await expect(app.getByRole('heading', { name: title, exact: true })).toBeVisible();
  };
  await add('Сила', 'Мера взаимодействия тел.');
  await app.getByRole('button', { name: 'Все заметки' }).click();
  await add('Импульс', 'Связан с понятием [[сила]] и с понятием [[Энергия]].');
  // The link to an existing note opens it; the note shows what points to it.
  await block(app, 'Импульс').getByRole('button', { name: 'Сила', exact: true }).click();
  await expect(app.getByRole('heading', { name: 'Сила', exact: true })).toBeVisible();
  await expect(block(app, 'На эту заметку ссылаются')).toContainText('Импульс');

  // A link to a note that does not exist yet offers to create it.
  await block(app, 'На эту заметку ссылаются').getByRole('button', { name: 'Импульс' }).click();
  await block(app, 'Импульс').getByRole('button', { name: 'Создать заметку «Энергия»' }).click();
  await expect(block(app, 'Новая заметка').getByLabel('Название')).toHaveValue('Энергия');
  await block(app, 'Новая заметка').getByLabel('Текст').fill('Способность совершать работу.');
  await block(app, 'Новая заметка').getByRole('button', { name: 'Сохранить заметку' }).click();
  await expect(block(app, 'На эту заметку ссылаются')).toContainText('Импульс');

  // Two notes may not share a title, because links find a note by it.
  await block(app, 'Энергия').getByRole('button', { name: 'Изменить' }).click();
  await block(app, 'Изменить заметку').getByLabel('Название').fill('сила');
  await block(app, 'Изменить заметку').getByRole('button', { name: 'Сохранить заметку' }).click();
  await expect(app.getByRole('alert')).toContainText('Заметка с таким названием уже есть');
  // A rename is followed by the links in other notes.
  await block(app, 'Изменить заметку').getByLabel('Название').fill('Энергия тела');
  await block(app, 'Изменить заметку').getByRole('button', { name: 'Сохранить заметку' }).click();
  await block(app, 'На эту заметку ссылаются').getByRole('button', { name: 'Импульс' }).click();
  await expect(block(app, 'Импульс').getByRole('button', { name: 'Энергия тела', exact: true })).toBeVisible();

  // A summary is started from the material and opens from it again.
  await pick(app, /^Библиотека$/);
  await app.getByRole('button', { name: 'Книга без файла' }).click();
  await block(app, 'Книга без файла').getByLabel('Название').fill('Физика, 10 класс');
  await block(app, 'Книга без файла').getByRole('button', { name: 'Добавить в библиотеку' }).click();
  await card(app, 'Физика, 10 класс').getByRole('button', { name: 'Написать конспект: Физика, 10 класс' }).click();
  await expect(app.getByRole('heading', { name: 'Конспект: Физика, 10 класс' })).toBeVisible();
  await expect(app.locator('.kb-view')).toContainText('К материалу: Физика, 10 класс');
  await app.getByRole('button', { name: 'Все заметки' }).click();
  await app.getByLabel('Вид').selectOption('summary');
  await expect(app.locator('.rows.panel > li')).toHaveCount(1);

  await saved(app);
  await app.reload();
  await openView(app, 'Знания');
  await app.getByLabel('Поиск по базе знаний').fill('взаимодействия');
  await block(app, 'Найдено').getByRole('button', { name: /Сила/ }).click();
  await expect(block(app, 'Сила')).toContainText('Мера взаимодействия тел.');
});

test('cards come back after growing gaps; a forgotten card returns tomorrow and nothing is counted against the person', async ({ app }) => {
  await library(app);
  await pick(app, /^Карточки$/);
  await expect(app.getByRole('heading', { name: 'Карточек пока нет' })).toBeVisible();
  const add = async (front: string, back: string, deck: string) => {
    await app.getByRole('button', { name: 'Новая карточка' }).click();
    const form = block(app, 'Новая карточка');
    await form.getByLabel('Вопрос').fill(front);
    await form.getByLabel('Ответ').fill(back);
    await form.getByLabel('Колода').fill(deck);
    await form.getByRole('button', { name: 'Сохранить карточку' }).click();
  };
  await app.getByRole('button', { name: 'Новая карточка' }).click();
  await block(app, 'Новая карточка').getByRole('button', { name: 'Сохранить карточку' }).click();
  await expect(app.getByRole('alert')).toHaveText('У карточки должны быть вопрос и ответ.');
  await block(app, 'Новая карточка').getByRole('button', { name: 'Отмена' }).click();
  await add('abundant', 'обильный', 'IELTS');
  await add('scarce', 'скудный', 'IELTS');
  await add('F = ?', 'm · a', 'Физика');
  const today = block(app, 'Повторение');
  await expect(today).toContainText('ждут повторения: 3');
  await expect(today).toContainText('ничего не засчитывается против вас');
  await today.getByLabel('Колода').selectOption('IELTS');
  await expect(today).toContainText('ждут повторения: 2');
  await today.getByRole('button', { name: 'Начать повторение' }).click();

  const sitting = block(app, 'Повторение карточек');
  await expect(sitting).toContainText('1 из 2');
  await expect(sitting.locator('.card-face')).toHaveText('abundant');
  await sitting.getByRole('button', { name: 'Показать ответ' }).click();
  await expect(sitting.locator('.card-answer')).toHaveText('обильный');
  await expect(sitting.getByRole('button', { name: /Помню/ })).toContainText('через 2 дня');
  await sitting.getByRole('button', { name: /Помню/ }).click();
  await sitting.getByRole('button', { name: 'Показать ответ' }).click();
  await expect(sitting.getByRole('button', { name: /Не помню/ })).toContainText('через 1 день');
  await sitting.getByRole('button', { name: /Не помню/ }).click();
  await expect(sitting).toContainText('Карточек повторено: 2. На этот раз всё.');
  await sitting.getByRole('button', { name: 'К карточкам' }).click();

  const all = block(app, 'Все карточки');
  await expect(all.locator('li').filter({ hasText: 'abundant' })).toContainText('следующий раз 6 января');
  await expect(all.locator('li').filter({ hasText: 'scarce' })).toContainText('следующий раз 5 января');
  // No streaks, scores, penalties or counts of misses anywhere in the section.
  await expect(app.locator('.kb-view')).not.toContainText(/сери[яию]|подряд|штраф|балл|рейтинг|ошибок|пропущен|streak/i);
  await block(app, 'Повторение').getByLabel('Колода').selectOption('');
  await expect(block(app, 'Повторение')).toContainText('ждут повторения: 1');
  await all.getByRole('button', { name: 'Пауза: F = ?' }).click();
  await expect(all.locator('li').filter({ hasText: 'F = ?' })).toContainText('на паузе');
  await expect(block(app, 'Повторение')).toContainText('ждут повторения: 0');
  await expect(block(app, 'Повторение').getByRole('button', { name: 'Начать повторение' })).toBeDisabled();

  // The home screen and the weekly review show the same facts.
  await openView(app, 'Главная');
  const tile = app.locator('.tile', { has: app.getByRole('heading', { name: 'Знания' }) });
  await expect(tile).toContainText('Карточки на сегодня не ждут.');
  await app.clock.fastForward(2 * 24 * 3600 * 1000);
  await expect(tile).toContainText('Карточек ждёт повторения: 2');
  await tile.getByRole('button', { name: 'К карточкам' }).click();
  await expect(block(app, 'Повторение')).toContainText('ждут повторения: 2');
  await openView(app, 'Главная');
  await app.locator('.tile', { has: app.getByRole('heading', { name: 'Неделя в цифрах' }) }).getByRole('button', { name: 'Обзор недели' }).click();
  await expect(block(app, 'Знания')).toContainText('Карточек повторено');
  await expect(block(app, 'Знания').locator('.facts')).toContainText('2');
});

test('reading and reviewing are planned only when the day has room, and the section can be hidden', async ({ app }) => {
  await library(app);
  await app.getByRole('button', { name: 'Книга без файла' }).click();
  await block(app, 'Книга без файла').getByLabel('Название').fill('Алгебра');
  await block(app, 'Книга без файла').getByRole('button', { name: 'Добавить в библиотеку' }).click();
  const book = card(app, 'Алгебра');
  await book.getByRole('button', { name: 'Запланировать занятие: чтение «Алгебра»' }).click();
  await book.getByLabel('Минут').fill('180');
  await book.getByRole('button', { name: 'Добавить в расписание' }).click();
  await expect(book.getByRole('status')).toContainText('4 января');
  // The day is full now: one more session is refused instead of being squeezed in.
  await book.getByRole('button', { name: 'Запланировать занятие: чтение «Алгебра»' }).click();
  await book.getByLabel('Минут').fill('30');
  await book.getByRole('button', { name: 'Добавить в расписание' }).click();
  await expect(book.getByRole('alert')).toBeVisible();
  await openView(app, 'Задачи');
  await expect(app.locator('.task-card').filter({ hasText: 'Чтение: Алгебра' })).toHaveCount(1);

  await openView(app, 'Настройки');
  await app.getByRole('checkbox', { name: 'Знания', exact: true }).uncheck();
  await expect(app.locator('.nav').getByRole('button', { name: 'Знания', exact: true })).toHaveCount(0);
  await openView(app, 'Главная');
  await expect(app.getByRole('heading', { name: 'Знания' })).toHaveCount(0);
});

test('the knowledge centre fits every width from 320 to 3840 px', async ({ app }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'widths are set by the test itself');
  await library(app);
  await addFile(app, 'Дневник внимания.txt', Buffer.from(TEXT_BOOK, 'utf8'), 'text/plain');
  await block(app, 'Новый материал').getByLabel('Теги').fill('внимание, отдых, очень-длинный-тег-без-пробелов-чтобы-проверить-перенос');
  await block(app, 'Новый материал').getByRole('button', { name: 'Добавить в библиотеку' }).click();
  await addFile(app, 'Physics notes.pdf', makePdf(['Energy is conserved']), 'application/pdf');
  await block(app, 'Новый материал').getByRole('button', { name: 'Добавить в библиотеку' }).click();
  for (const width of [320, 375, 390, 768, 1024, 1440, 1920, 2560, 3840]) {
    await app.setViewportSize({ width, height: 900 });
    await expectNoSidewaysScroll(app);
    await card(app, 'Дневник внимания').getByRole('button', { name: /Дневник внимания/ }).first().click();
    await expect(app.locator('.reader-text')).toBeVisible();
    await expectNoSidewaysScroll(app);
    await app.getByRole('button', { name: 'К библиотеке' }).click();
    await card(app, 'Physics notes').getByRole('button', { name: /Physics notes/ }).first().click();
    await expect(app.getByRole('img', { name: 'Страница 1: Physics notes' })).toBeVisible();
    await expectNoSidewaysScroll(app);
    await app.getByRole('button', { name: 'К библиотеке' }).click();
    for (const tab of [/^Заметки$/, /^Карточки$/, /^Цитаты$/, /^Библиотека$/]) {
      await pick(app, tab);
      await expectNoSidewaysScroll(app);
    }
  }
});
