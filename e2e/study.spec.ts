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
  await topics.getByRole('button', { name: 'Добавить разделы экзамена' }).click();
  await expect(topics.locator('.rows li')).toHaveCount(4);
  await expect(topics).toContainText('Geometry and Trigonometry');
  await expect(topics.getByRole('link', { name: 'satsuite.collegeboard.org' })).toBeVisible();
  await topics.getByLabel('Состояние: Algebra').selectOption({ label: 'Освоена' });
  await expect(topics).toContainText('освоено 1 из 4');

  const mistakes = block(app, 'База ошибок');
  await mistakes.getByLabel('Что пошло не так').fill('Перепутал синус и косинус');
  await mistakes.getByLabel('Как правильно').fill('Нарисовать треугольник');
  await mistakes.getByLabel('Тема ошибки').selectOption({ label: 'Geometry and Trigonometry' });
  await mistakes.getByRole('button', { name: 'Записать ошибку' }).click();
  await expect(mistakes).toContainText('Geometry and Trigonometry: неразобранных ошибок — 1');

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
  await app.getByRole('button', { name: 'Физика' }).click();
  const topics = block(app, 'Темы');
  await topics.getByRole('button', { name: 'Добавить основные темы' }).click();
  await expect(topics.locator('.rows li')).toHaveCount(4);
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
