import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { makePdf, TEXT_BOOK } from './files';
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
  for (const kind of ['День', 'Квартал', 'Год']) {
    await pick(app, new RegExp(`^${kind}$`));
    await check(`review: ${kind}`);
  }
  await pick(app, /^Аналитика$/);
  await check('analytics');
  await app.getByRole('button', { name: 'Настроить блоки' }).click();
  await check('analytics: setup');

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
  // The knowledge centre: the library with a text and a PDF, the reader in both modes, notes, cards, quotes and search.
  await openView(app, 'Знания');
  await check('kb: empty library');
  const file = app.getByLabel('Файл PDF, EPUB, TXT или сохранённая страница');
  await file.setInputFiles({ name: 'Дневник внимания.txt', mimeType: 'text/plain', buffer: Buffer.from(TEXT_BOOK) });
  await app.getByLabel('Теги').fill('внимание, отдых');
  await check('kb: material form');
  await app.getByRole('button', { name: 'Добавить в библиотеку' }).click();
  await file.setInputFiles({ name: 'Physics notes.pdf', mimeType: 'application/pdf', buffer: makePdf(['Energy is conserved']) });
  await app.getByRole('button', { name: 'Добавить в библиотеку' }).click();
  await check('kb: library');
  await app.getByRole('button', { name: 'Читать: Дневник внимания' }).click();
  await expect(app.locator('.reader-text')).toBeVisible();
  await app.getByRole('button', { name: 'Закладка здесь' }).click();
  await app.getByRole('button', { name: 'Поставить закладку' }).click();
  await check('kb: reader');
  await app.getByRole('button', { name: 'К библиотеке' }).click();
  await app.getByRole('button', { name: 'Читать: Physics notes' }).click();
  await expect(app.getByRole('img', { name: 'Страница 1: Physics notes' })).toBeVisible();
  await check('kb: pdf page');
  await app.getByRole('button', { name: 'К библиотеке' }).click();
  await pick(app, /^Заметки$/);
  await app.getByRole('button', { name: 'Новая заметка' }).click();
  await app.getByLabel('Название').fill('Сила');
  await app.getByLabel('Текст').fill('См. [[Импульс]] и ещё.');
  await check('kb: note form');
  await app.getByRole('button', { name: 'Сохранить заметку' }).click();
  await check('kb: note');
  await app.getByRole('button', { name: 'Все заметки' }).click();
  await check('kb: notes');
  await pick(app, /^Карточки$/);
  await app.getByRole('button', { name: 'Новая карточка' }).click();
  await app.getByLabel('Вопрос').fill('abundant');
  await app.getByLabel('Ответ').fill('обильный');
  await app.getByRole('button', { name: 'Сохранить карточку' }).click();
  await check('kb: cards');
  await app.getByRole('button', { name: 'Начать повторение' }).click();
  await app.getByRole('button', { name: 'Показать ответ' }).click();
  await check('kb: card sitting');
  await app.getByRole('button', { name: 'Закончить на сегодня' }).click();
  await pick(app, /^Цитаты$/);
  await app.getByRole('button', { name: 'Новая цитата' }).click();
  await app.getByLabel('Текст цитаты').fill('Отдых — часть работы.');
  await app.getByRole('button', { name: 'Сохранить цитату' }).click();
  await check('kb: quotes');
  await app.getByLabel('Поиск по базе знаний').fill('отдых');
  await expect(app.getByRole('heading', { name: 'Найдено' })).toBeVisible();
  await check('kb: search');
  await app.getByLabel('Поиск по базе знаний').fill('');

  await openView(app, 'Настройки');
  await app.getByRole('checkbox', { name: 'Защитить копию паролем' }).check();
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
  await pick(app, /^Год$/);
  await check('review: year, dark');
  await pick(app, /^Аналитика$/);
  await check('analytics, dark');
  await openView(app, 'Личное');
  await pick(app, /^Духовное$/);
  await check('spirit, dark');
  await openView(app, 'Проекты');
  await check('dev, dark');
  await pick(app, /^Навыки$/);
  await check('dev: skills, dark');
  await openView(app, 'Знания');
  await pick(app, /^Библиотека$/);
  await check('kb, dark');
  await app.getByRole('button', { name: 'Читать: Дневник внимания' }).click();
  await check('kb: reader, dark');
  await app.getByRole('button', { name: 'К библиотеке' }).click();
  await pick(app, /^Карточки$/);
  await check('kb: cards, dark');

  // The assistant and the automatic copies, switched on: their settings and the assistant's panel, in both themes.
  await openView(app, 'Настройки');
  const ai = app.locator('section.panel', { has: app.getByRole('heading', { name: 'ИИ-помощник', level: 2 }) });
  await ai.getByLabel('Включить ИИ-помощника').check();
  await ai.getByLabel('Где работает модель').selectOption('openrouter');
  await ai.getByRole('button', { name: 'Добавить', exact: true }).click();
  await ai.getByLabel('Адрес (Base URL)').fill('https://llm.example.org/v1');
  await ai.getByLabel('Адрес (Base URL)').blur();
  await app.getByRole('button', { name: 'Настроить автоматические копии' }).click();
  await check('settings: assistant and copies, dark');
  await app.getByRole('button', { name: 'ИИ-помощник' }).click();
  const assistant = app.getByRole('dialog', { name: 'ИИ-помощник' });
  await assistant.getByRole('button', { name: 'Показать, что будет отправлено' }).click();
  await check('assistant, dark');
  await assistant.getByRole('button', { name: 'История' }).click();
  await check('assistant: history, dark');
  await app.keyboard.press('Escape');
  await pick(app, /^Светлая$/);
  await check('settings: assistant and copies, light');
  await app.getByRole('button', { name: 'ИИ-помощник' }).click();
  await assistant.getByRole('button', { name: 'Показать, что будет отправлено' }).click();
  await check('assistant, light');

  expect(found).toEqual({});
});
