import { readFileSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, openCalendar, saved, test } from './support';

async function openStudy(page: Page, tab?: 'SAT' | 'IELTS' | 'Предметы') {
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
  await page.getByRole('button', { name: 'Учёба' }).click();
  if (tab) await pick(page, tab);
}
/** Chooses an option of a segmented control by clicking its label, as a person would. */
const pick = (page: Page, name: string) => page.locator('.segmented label').filter({ hasText: new RegExp(`^${name}$`) }).click();
const block = (page: Page, title: string) => page.locator('.study-block', { has: page.getByRole('heading', { name: title, exact: true }) });

test('SAT: official content domains, a mistake log with weak topics, practice results and their total', async ({ app }) => {
  await openStudy(app, 'SAT');
  const topics = block(app, 'Темы');
  await topics.getByRole('button', { name: 'Добавить официальный список тем' }).click();
  // Four content domains and the nineteen skills College Board lists under them.
  await expect(topics.locator('.rows > li')).toHaveCount(23);
  await expect(topics.locator('.rows > li.sub')).toHaveCount(19);
  await expect(topics.getByRole('button', { name: 'Добавить официальный список тем' })).toHaveCount(0);
  await expect(topics).toContainText('Geometry and Trigonometry');
  await expect(topics.getByRole('link', { name: 'satsuite.collegeboard.org' })).toBeVisible();
  await topics.getByLabel('Состояние: Algebra').selectOption({ label: 'Освоена' });
  await expect(topics).toContainText('освоено 1 из 23');

  const mistakes = block(app, 'База ошибок');
  await mistakes.getByLabel('Что пошло не так').fill('Перепутал синус и косинус');
  await mistakes.getByLabel('Как правильно').fill('Нарисовать треугольник');
  await mistakes.getByLabel('Тема ошибки').selectOption({ label: 'Geometry and Trigonometry' });
  await mistakes.getByRole('button', { name: 'Записать ошибку' }).click();
  await expect(block(app, 'Слабые темы')).toContainText('Geometry and Trigonometry');
  await expect(block(app, 'Слабые темы')).toContainText('неразобранных ошибок — 1');

  const results = block(app, 'Пробные экзамены');
  await results.getByLabel('Math').fill('1000');
  await results.getByLabel('Reading & Writing').fill('650');
  await results.getByRole('button', { name: 'Записать результат' }).click();
  await expect(results.getByRole('alert')).toBeVisible();
  await results.getByLabel('Math').fill('700');
  await results.getByRole('button', { name: 'Записать результат' }).click();
  await expect(results).toContainText('итого 1350');
  await expectNoSidewaysScroll(app);
  await saved(app);
  await app.reload();
  await pick(app, 'SAT');
  await expect(block(app, 'Пробные экзамены')).toContainText('итого 1350');
  await pick(app, 'Обзор');
  await expect(block(app, 'Слабые темы')).toContainText('Geometry and Trigonometry');
});

test('IELTS: the overall band follows the published rule, modules keep their own progress, an essay is saved', async ({ app }) => {
  await openStudy(app, 'IELTS');
  const results = block(app, 'Пробные экзамены');
  for (const scores of [['6', '6', '5', '6'], ['6.5', '6.5', '5', '7']]) {
    for (const [i, label] of ['Listening', 'Reading', 'Writing', 'Speaking'].entries()) await results.getByLabel(label).fill(scores[i]!);
    await results.getByRole('button', { name: 'Записать результат' }).click();
  }
  await expect(results).toContainText('общий 6.5');
  await expect(results.locator('.modules li').first()).toContainText('6.5');
  await expect(results.locator('.modules li').first()).toContainText('+0.5');
  await expect(results.getByRole('link', { name: 'ielts.org' })).toBeVisible();
  await expect(results.getByRole('img', { name: /Динамика результатов/ })).toBeVisible();

  await pick(app, 'Writing');
  const essays = block(app, 'Эссе и разбор');
  await essays.getByLabel('Тема эссе').fill('Technology in education');
  await essays.getByLabel('Текст эссе').fill('Some people believe…');
  for (const criterion of ['Task Response', 'Coherence & Cohesion', 'Lexical Resource', 'Grammatical Range']) await essays.getByLabel(criterion).fill('6.5');
  await essays.getByRole('button', { name: 'Сохранить эссе' }).click();
  await expect(essays).toContainText('собственная оценка 6.5');
  await expectNoSidewaysScroll(app);
});

test('cards come back for review at growing intervals and nothing is punished', async ({ app }) => {
  await openStudy(app, 'IELTS');
  await pick(app, 'Vocabulary');
  const cards = block(app, 'Карточки для повторения');
  for (const [front, back] of [['reluctant', 'неохотный'], ['thorough', 'тщательный']] as const) {
    await cards.getByRole('textbox', { name: 'Вопрос или слово' }).fill(front);
    await cards.getByRole('textbox', { name: 'Ответ или перевод' }).fill(back);
    await cards.getByRole('button', { name: 'Добавить карточку' }).click();
  }
  await expect(cards).toContainText('всего 2, сегодня к повторению 2');
  await app.getByRole('button', { name: 'Главная' }).click();
  await expect(app.locator('.tile', { hasText: 'Повторение' })).toContainText('Сегодня к повторению: 2.');
  await app.getByRole('button', { name: 'Открыть учёбу' }).click();
  await app.getByRole('button', { name: 'Начать повторение' }).click();
  const dialog = app.getByRole('dialog');
  await expect(dialog).toContainText('reluctant');
  await dialog.getByRole('button', { name: 'Показать ответ' }).click();
  await expect(dialog).toContainText('неохотный');
  await dialog.getByRole('button', { name: 'Помню' }).click();
  await dialog.getByRole('button', { name: 'Показать ответ' }).click();
  await dialog.getByRole('button', { name: 'Повторить завтра' }).click();
  await expect(dialog).toContainText('На сегодня всё повторено.');
  await dialog.getByRole('button', { name: 'Закрыть' }).last().click();
  await expect(app.getByText('Сегодня повторять нечего.')).toBeVisible();
});

test('a preparation plan becomes sessions in the calendar and obeys the limits', async ({ app }) => {
  await openStudy(app, 'SAT');
  await block(app, 'План подготовки').getByRole('button', { name: 'Составить план подготовки' }).click();
  const dialog = app.getByRole('dialog');
  await expect(dialog.getByLabel('Название')).toHaveValue('SAT Math');
  await dialog.getByLabel('Одно занятие, мин').fill('240');
  await expect(dialog).toContainText('не поместятся в дневной лимит');
  await dialog.getByLabel('Одно занятие, мин').fill('45');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(block(app, 'План подготовки')).toContainText('SAT Math');
  await openCalendar(app, 'День');
  await expect(app.locator('.block.task')).toContainText('SAT Math');
});

test('school subjects: add one, fill its topics, record a test, delete it with everything', async ({ app }) => {
  await openStudy(app, 'Предметы');
  await app.getByRole('button', { name: 'Добавить в мои предметы: Физика' }).click();
  const topics = block(app, 'Темы');
  await expect(topics.locator('.rows > li')).toHaveCount(4);
  await expect(topics).toContainText('Оптика');
  const results = block(app, 'Пробные экзамены');
  await results.getByLabel('Балл').fill('18');
  await results.getByLabel('Из скольких').fill('20');
  await results.getByRole('button', { name: 'Записать результат' }).click();
  await expect(results).toContainText('90%');
  await app.getByRole('button', { name: 'Удалить предмет' }).click();
  await app.getByRole('button', { name: 'Да, удалить' }).click();
  await expect(app.getByText('Добавьте предметы')).toBeVisible();
});

test('a task of its own repeats on chosen weekdays; future repeats can be removed together', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await app.getByRole('button', { name: 'Задачи' }).click();
  await app.getByRole('button', { name: 'Добавить задачу' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Название').fill('Полить цветы');
  await dialog.getByRole('radio', { name: 'По дням недели' }).check({ force: true });
  await dialog.getByRole('checkbox', { name: 'Пн' }).check({ force: true });
  await dialog.getByRole('checkbox', { name: 'Чт' }).check({ force: true });
  await dialog.getByLabel('Повторять до').fill('2027-01-31');
  await expect(dialog).toContainText('Будет создано 8 задач.');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await pick(app, 'Месяц');
  await expect(app.locator('.task-card', { hasText: 'Полить цветы' })).toHaveCount(8);

  await app.locator('.task-card', { hasText: 'чт, 14 янв.' }).locator('.task-card-main').click();
  await dialog.getByRole('button', { name: 'В корзину все будущие повторы' }).click();
  await expect(app.locator('.task-card', { hasText: 'Полить цветы' })).toHaveCount(3);
  await pick(app, 'Корзина');
  await expect(app.locator('.task-card', { hasText: 'Полить цветы' })).toHaveCount(5);
});

test('a topic keeps a summary, subtopics and assignments; assignment results show up in weak topics', async ({ app }) => {
  await openStudy(app, 'SAT');
  const topics = block(app, 'Темы');
  await topics.getByRole('textbox', { name: 'Новая тема' }).fill('Quadratics');
  await topics.getByRole('button', { name: 'Добавить', exact: true }).click();
  await topics.getByRole('button', { name: 'Открыть тему: Quadratics' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Конспект').fill('Дискриминант: b² − 4ac. Вершина: x = −b / 2a.');
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).first().click();
  await expect(dialog.getByRole('status')).toHaveText('Сохранено');
  await dialog.getByRole('textbox', { name: 'Новая подтема' }).fill('Vertex form');
  await dialog.getByRole('button', { name: 'Добавить', exact: true }).click();
  await expect(dialog.locator('.rows li', { hasText: 'Vertex form' })).toBeVisible();

  // An assignment set for later, then done with a poor result.
  await dialog.getByRole('textbox', { name: 'Что нужно сделать' }).fill('Вариант 1, задачи 1–10');
  await dialog.getByRole('button', { name: 'Добавить задание' }).click();
  const row = dialog.locator('.practice-row', { hasText: 'Вариант 1' });
  await expect(row).toContainText('ещё не выполнено');
  await row.getByRole('button', { name: 'Записать результат' }).click();
  await row.getByRole('textbox', { name: 'Верных ответов' }).fill('12');
  await row.getByRole('textbox', { name: 'Всего вопросов' }).fill('10');
  await row.getByRole('button', { name: 'Сохранить' }).click();
  await expect(row.getByRole('alert')).toBeVisible();
  await row.getByRole('textbox', { name: 'Верных ответов' }).fill('4');
  await row.getByRole('button', { name: 'Сохранить' }).click();
  await expect(row).toContainText('верно 4 из 10 (40%)');
  await dialog.getByRole('button', { name: 'Закрыть' }).last().click();

  await expect(topics.locator('.rows > li.sub')).toContainText('Vertex form');
  await expect(topics.locator('.rows > li').first()).toContainText('есть конспект');
  await expect(topics.locator('.rows > li').first()).toContainText('заданий: 1');
  await expect(block(app, 'Задания')).toContainText('Quadratics');
  const weak = block(app, 'Слабые темы');
  await expect(weak).toContainText('Quadratics');
  await expect(weak).toContainText('в заданиях верно 4 из 10 (40%)');
  await expectNoSidewaysScroll(app);

  await saved(app);
  await app.reload();
  await pick(app, 'SAT');
  await block(app, 'Темы').getByRole('button', { name: 'Открыть тему: Quadratics' }).click();
  await expect(app.getByRole('dialog').getByLabel('Конспект')).toHaveValue('Дискриминант: b² − 4ac. Вершина: x = −b / 2a.');
  await app.getByRole('dialog').getByRole('button', { name: 'Закрыть' }).last().click();

  // Removing the topic removes its subtopic; the assignment stays without a topic and no longer marks anything weak.
  await block(app, 'Темы').getByRole('button', { name: 'Убрать: Quadratics' }).click();
  await expect(block(app, 'Темы').locator('.rows > li')).toHaveCount(0);
  await expect(block(app, 'Задания')).toContainText('Вариант 1');
  await expect(block(app, 'Слабые темы')).toContainText('Нет данных');
});

test('IELTS: question types, tasks and criteria come from the official description; vocabulary has no ready list', async ({ app }) => {
  await openStudy(app, 'IELTS');
  await pick(app, 'Reading');
  const topics = block(app, 'Темы');
  await topics.getByRole('button', { name: 'Добавить официальный список тем' }).click();
  await expect(topics.locator('.rows > li')).toHaveCount(12);
  await expect(topics).toContainText('Matching headings');
  await expect(topics.getByRole('link', { name: 'ielts.org' })).toBeVisible();
  await pick(app, 'Writing');
  await block(app, 'Темы').getByRole('button', { name: 'Добавить официальный список тем' }).click();
  await expect(block(app, 'Темы')).toContainText('Coherence and cohesion');
  await expect(block(app, 'Темы').locator('.rows > li')).toHaveCount(8);
  await pick(app, 'Vocabulary');
  await expect(block(app, 'Темы')).toContainText('нет официального списка тем');
  await expect(block(app, 'Темы').getByRole('button', { name: 'Добавить официальный список тем' })).toHaveCount(0);
});

test('the subject catalogue can be edited, extended and restored; a subject can be renamed', async ({ app }) => {
  await openStudy(app, 'Предметы');
  const catalog = block(app, 'Каталог предметов');
  await expect(catalog.locator('.rows > li')).toHaveCount(6);
  await catalog.getByRole('button', { name: 'Изменить в каталоге: Физика' }).click();
  await catalog.getByLabel('Темы').fill('Механика\nОптика\nКвантовая физика');
  await catalog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(catalog).toContainText('Механика, Оптика, Квантовая физика');

  await catalog.getByRole('button', { name: 'Новый предмет каталога' }).click();
  await catalog.getByLabel('Название предмета').fill('Химия');
  await catalog.getByLabel('Темы').fill('Строение атома\nХимическая связь');
  await catalog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(catalog.locator('.rows > li')).toHaveCount(7);
  await catalog.getByRole('button', { name: 'Убрать: CSCA' }).click();
  await expect(catalog.locator('.rows > li')).toHaveCount(6);

  await catalog.getByRole('button', { name: 'Добавить в мои предметы: Химия' }).click();
  await expect(block(app, 'Темы').locator('.rows > li')).toHaveCount(2);
  await expect(catalog.getByRole('button', { name: 'Добавить в мои предметы: Химия' })).toHaveCount(0);
  await app.getByRole('button', { name: 'Переименовать' }).click();
  await app.getByRole('textbox', { name: 'Название предмета' }).fill('Химия, 10 класс');
  await app.getByRole('button', { name: 'Сохранить' }).click();
  await expect(app.getByLabel('Предмет', { exact: true })).toContainText('Химия, 10 класс');

  await saved(app);
  await app.reload();
  await pick(app, 'Предметы');
  await expect(block(app, 'Каталог предметов')).toContainText('Квантовая физика');
  await block(app, 'Каталог предметов').getByRole('button', { name: 'Вернуть исходный каталог' }).click();
  await block(app, 'Каталог предметов').getByRole('button', { name: 'Да, вернуть' }).click();
  await expect(block(app, 'Каталог предметов').locator('.rows > li')).toHaveCount(6);
  await expect(block(app, 'Каталог предметов')).toContainText('CSCA');
  // The subject that was added from the catalogue stays.
  await expect(app.getByLabel('Предмет', { exact: true })).toContainText('Химия, 10 класс');
  await expectNoSidewaysScroll(app);
});

test('reviews get time in the calendar only after a preview, within the limits, and can be taken out', async ({ app }) => {
  await openStudy(app, 'IELTS');
  await pick(app, 'Vocabulary');
  const cards = block(app, 'Карточки для повторения');
  for (const front of ['reluctant', 'thorough']) {
    await cards.getByRole('textbox', { name: 'Вопрос или слово' }).fill(front);
    await cards.getByRole('button', { name: 'Добавить карточку' }).click();
  }
  await pick(app, 'Обзор');
  const review = block(app, 'Повторение');
  await review.getByRole('button', { name: 'Найти время для повторения' }).click();
  await expect(review.locator('.preview')).toContainText('пн, 4 января: записей — 2, 5 мин');
  // Nothing is in the calendar until the plan is accepted.
  await review.getByRole('button', { name: 'Отмена' }).click();
  await expect(review.locator('.preview')).toHaveCount(0);
  await expect(review).not.toContainText('В календаре занятий повторения');

  await review.getByRole('button', { name: 'Найти время для повторения' }).click();
  await review.getByRole('button', { name: 'Поставить в календарь' }).click();
  await expect(review).toContainText('В календаре занятий повторения: 1.');
  await openCalendar(app, 'День');
  await expect(app.locator('.block.task')).toContainText('Повторение: 2');

  await app.getByRole('button', { name: 'Учёба' }).click();
  await block(app, 'Повторение').getByRole('button', { name: 'Убрать повторение из календаря' }).click();
  await expect(block(app, 'Повторение')).not.toContainText('В календаре занятий повторения');
  await openCalendar(app, 'День');
  await expect(app.locator('.block.task')).toHaveCount(0);
});

test('study progress goes to a file of its own and comes back: new records are added, a replacement asks first', async ({ app }, testInfo) => {
  await openStudy(app, 'IELTS');
  await pick(app, 'Vocabulary');
  const cards = block(app, 'Карточки для повторения');
  await cards.getByRole('textbox', { name: 'Вопрос или слово' }).fill('reluctant');
  await cards.getByRole('button', { name: 'Добавить карточку' }).click();
  await pick(app, 'Обзор');
  const transfer = block(app, 'Перенос прогресса');
  const download = app.waitForEvent('download');
  await transfer.getByRole('button', { name: 'Сохранить файл учёбы' }).click();
  const file = testInfo.outputPath('study.json');
  const saved_ = await download;
  expect(saved_.suggestedFilename()).toBe('2027-study-2027-01-04.json');
  await saved_.saveAs(file);
  const parsed = JSON.parse(readFileSync(file, 'utf8'));
  expect(parsed.kind).toBe('study');
  expect(parsed.study.cards).toHaveLength(1);
  expect(Object.keys(parsed)).toEqual(['app', 'kind', 'formatVersion', 'exportedAt', 'study']);

  // A file from another device: the same card and one more.
  parsed.study.cards.push({ ...parsed.study.cards[0], id: 'other', front: 'thorough' });
  const incoming = testInfo.outputPath('incoming.json');
  writeFileSync(incoming, JSON.stringify(parsed));
  await transfer.locator('input[type=file]').setInputFiles(incoming);
  await expect(transfer.getByRole('alert')).toContainText('В файле записей: 2. Новых для этого устройства: 1.');
  await transfer.getByRole('button', { name: 'Добавить новые записи' }).click();
  await expect(transfer.getByRole('status')).toContainText('Добавлено записей: 1.');
  await pick(app, 'IELTS');
  await pick(app, 'Vocabulary');
  await expect(block(app, 'Карточки для повторения')).toContainText('всего 2');

  // Replacing everything needs a second, explicit yes.
  parsed.study.cards = [];
  writeFileSync(incoming, JSON.stringify(parsed));
  await pick(app, 'Обзор');
  await transfer.locator('input[type=file]').setInputFiles(incoming);
  await transfer.getByRole('button', { name: 'Заменить всё' }).click();
  await expect(transfer.getByRole('alert')).toContainText('будут заменены');
  await transfer.getByRole('button', { name: 'Да, заменить' }).click();
  await expect(app.getByText('Сегодня повторять нечего.')).toBeVisible();

  const wrong = testInfo.outputPath('wrong.json');
  writeFileSync(wrong, '{"hello":"world"}');
  await transfer.locator('input[type=file]').setInputFiles(wrong);
  await expect(transfer.getByRole('alert')).toContainText('Это не файл учёбы');
});
