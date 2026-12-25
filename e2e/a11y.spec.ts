import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { addGoal, expect, openCalendar, openView, test } from './support';

const pick = (page: Page, name: string | RegExp) => page.locator('.segmented label').filter({ hasText: name }).click();

/** Runs the WCAG 2.1 A and AA rules on what is on the screen and returns what breaks them, in short form. */
async function problemsOn(page: Page): Promise<string[]> {
  // Colours are measured after opening animations have finished: half-way through a fade they are not the real ones.
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}

test('every main screen passes the WCAG 2.1 A and AA checks, in light and dark themes', async ({ app }) => {
  test.slow();
  const found: Record<string, string[]> = {};
  const check = async (name: string) => {
    const problems = await problemsOn(app);
    if (problems.length > 0) found[name] = problems;
  };
  await check('first run');
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await addGoal(app, 'Английский');
  const goal = app.locator('.goal');
  await goal.getByRole('button', { name: /Этапы, показатели, история/ }).click();
  await goal.getByRole('button', { name: 'Новый этап' }).click();
  await goal.getByLabel('Что это за этап').fill('Пробный экзамен');
  await goal.getByRole('button', { name: 'Добавить этап' }).click();
  await goal.getByRole('button', { name: 'Новый показатель' }).click();
  await goal.getByLabel('Что измеряем').fill('Балл');
  await goal.getByLabel('Сейчас', { exact: true }).fill('5');
  await goal.getByLabel('Цель', { exact: true }).fill('7');
  await goal.getByRole('button', { name: 'Добавить показатель' }).click();
  await goal.getByRole('button', { name: /Поставить на паузу/ }).click();
  await check('goals');
  await goal.locator('.confirm').getByRole('button', { name: 'Отмена' }).click();
  await goal.getByRole('button', { name: 'Изменить: Английский' }).click();
  await check('goal form');
  await app.getByRole('dialog').getByRole('button', { name: 'Отмена' }).click();
  await pick(app, /^Обзоры$/);
  await check('review');

  await openView(app, 'Главная');
  await check('home');
  for (const mode of ['День', 'Неделя', 'Лента', 'Список', 'Месяц', 'Год'] as const) {
    await openCalendar(app, mode);
    await check(`calendar: ${mode}`);
  }
  await openView(app, 'Задачи');
  await check('tasks');
  await openView(app, 'Учёба');
  await check('study');
  for (const tab of ['SAT', 'IELTS', 'Предметы', 'Поступление']) {
    await pick(app, new RegExp(`^${tab}$`));
    await check(`study: ${tab}`);
  }
  await openView(app, 'Личное');
  for (const tab of ['Привычки', 'Самочувствие', 'Сон и отдых', 'Нагрузка', 'Заметки', 'Каратэ', 'Духовное']) {
    await pick(app, new RegExp(`^${tab}$`));
    await check(`life: ${tab}`);
  }
  for (const mode of ['Календарь', 'Коран', 'Цели и материалы', 'Заметки и закладки']) {
    await pick(app, new RegExp(`^${mode}$`));
    await check(`spirit: ${mode}`);
  }
  await openView(app, 'Проекты');
  await app.getByRole('button', { name: 'Новый проект' }).click();
  await app.locator('.study-block', { hasText: 'Новый проект' }).getByLabel('Название').fill('Сайт');
  await check('dev: project form');
  await app.getByRole('button', { name: 'Добавить проект' }).click();
  await check('dev: projects');
  await app.getByRole('button', { name: 'Открыть проект: Сайт' }).click();
  for (const page of ['Обзор', 'Этапы', 'Задачи', 'Заметки', 'GitHub']) {
    await pick(app, new RegExp(`^${page}$`));
    if (page === 'Этапы') {
      await app.getByRole('button', { name: 'Новый этап' }).click();
      await app.getByLabel('Что это за этап').fill('Каркас');
      await app.getByRole('button', { name: 'Добавить этап' }).click();
    }
    if (page === 'Задачи') {
      await app.getByRole('button', { name: 'Новая задача проекта' }).click();
      await app.getByRole('dialog').getByLabel('Название').fill('Вёрстка');
      await check('dev: task form');
      await app.getByRole('dialog').getByRole('button', { name: 'Сохранить' }).click();
    }
    await check(`dev: ${page}`);
  }
  for (const tab of ['Навыки', 'Гранты', 'Портфолио']) {
    await pick(app, new RegExp(`^${tab}$`));
    await check(`dev: ${tab}`);
  }
  await openView(app, 'Настройки');
  await check('settings');

  // The same screens that carry the most colour, in the dark theme.
  await pick(app, /^Тёмная$/);
  await check('settings, dark');
  await openView(app, 'Главная');
  await check('home, dark');
  await openCalendar(app, 'Месяц');
  await check('calendar: month, dark');
  await openView(app, 'Цели');
  await pick(app, /^Цели$/);
  await check('goals, dark');
  await pick(app, /^Обзоры$/);
  await check('review, dark');
  await openView(app, 'Личное');
  await pick(app, /^Духовное$/);
  await check('spirit, dark');
  await openView(app, 'Проекты');
  await check('dev, dark');
  await pick(app, /^Навыки$/);
  await check('dev: skills, dark');

  expect(found).toEqual({});
});
