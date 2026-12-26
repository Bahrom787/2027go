import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { addGoal, expect, expectNoSidewaysScroll, openCalendar, openView, saved, test } from './support';

const pick = (page: Page, name: string | RegExp) => page.locator('.segmented label').filter({ hasText: name }).click();
const block = (page: Page, title: string) => page.locator('.study-block', { has: page.getByRole('heading', { name: title, exact: true }) });
const BLAME = /провал|штраф|плохо|отста|должн|не справ|виноват|рейтинг|балл|серия|уровень \d/i;
// A one-pixel PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function start(page: Page) {
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
}
async function tool(page: Page, name: string) {
  await openView(page, 'Инструменты');
  await pick(page, new RegExp(`^${name}$`));
}
async function problemsOn(page: Page): Promise<string[]> {
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}

test('thoughts, diary, decisions, letters and shopping: written by the person, kept, private where it should be', async ({ app }) => {
  await start(app);
  // A thought is caught and later sent to the task inbox.
  await tool(app, 'Мысли');
  const catchBlock = block(app, 'Записать мысль');
  await catchBlock.getByLabel('Что в голове').fill('Позвонить тренеру насчёт сборов');
  await catchBlock.getByLabel('Что в голове').press('Control+Enter');
  const thoughts = block(app, 'Записанные мысли');
  await expect(thoughts.locator('.rows > li')).toHaveCount(1);
  await thoughts.getByRole('button', { name: /^Во «Входящие»: Позвонить тренеру/ }).click();
  await expect(catchBlock.getByRole('status')).toContainText('перенесена во «Входящие»');
  await expect(thoughts).toContainText('Пока пусто');
  await openView(app, 'Задачи');
  await app.getByRole('radio', { name: 'Входящие' }).check({ force: true });
  await expect(app.getByText('Позвонить тренеру насчёт сборов')).toBeVisible();

  // The diary: an entry, its text hidden from the list on request; private by default.
  await tool(app, 'Дневник');
  const entry = block(app, 'Новая запись');
  await expect(entry).toContainText('ИИ-помощнику он не передаётся');
  await entry.getByLabel('Заголовок (необязательно)').fill('Первый день');
  await entry.getByLabel('Текст').fill('Сегодня было спокойно и тепло.');
  await entry.getByRole('button', { name: 'Сохранить' }).click();
  await expect(app.getByRole('status')).toHaveText('Запись сохранена.');
  const entries = block(app, 'Записи');
  await expect(entries).toContainText('Сегодня было спокойно');
  await entries.getByLabel('Не показывать тексты в списке (на этом устройстве)').check();
  await expect(entries).not.toContainText('Сегодня было спокойно');
  await expect(entries).toContainText('Первый день');

  // A decision with a day to look at it again: on that day it is marked quietly.
  await tool(app, 'Решения');
  const decision = block(app, 'Новое решение');
  await decision.getByLabel('Что решаю').fill('Какой курс английского выбрать');
  await decision.getByLabel('Варианты').fill('Вечерний\nВыходного дня');
  await decision.getByLabel('Что выбрано').fill('Выходного дня');
  await decision.getByLabel('Почему').fill('Не мешает каратэ');
  await decision.getByLabel('Вернуться к решению').fill('2027-01-04');
  await decision.getByRole('button', { name: 'Сохранить' }).click();
  await expect(app.locator('.view').getByRole('status').first()).toContainText('можно вернуться');
  await expect(block(app, 'Решения')).toContainText('выбрано: Выходного дня');

  // A letter to the future: sealed, its text not on the page until opened on purpose.
  await tool(app, 'Письма в будущее');
  const letter = block(app, 'Новое письмо');
  await letter.getByLabel('Заголовок (необязательно)').fill('Себе в феврале');
  await letter.getByLabel('Открыть').fill('2027-02-04');
  await letter.getByLabel('Письмо').fill('Ты справился с первым месяцем.');
  await letter.getByRole('button', { name: 'Запечатать' }).click();
  await expect(letter.getByRole('status')).toContainText('запечатано до 4 февраля 2027');
  const letters = block(app, 'Письма');
  await expect(letters).toContainText('откроется 4 февраля 2027');
  await expect(app.locator('body')).not.toContainText('Ты справился с первым месяцем.');
  await letters.getByRole('button', { name: 'Открыть раньше' }).click();
  await letters.getByRole('alert').getByRole('button', { name: 'Открыть', exact: true }).click();
  await expect(letters).toContainText('Ты справился с первым месяцем.');

  // Shopping: a list, items, ticks, and clearing what was bought.
  await tool(app, 'Покупки');
  await block(app, 'Новый список').getByLabel('Название списка').fill('Базар');
  await block(app, 'Новый список').getByRole('button', { name: 'Создать список' }).click();
  const list = block(app, 'Базар');
  for (const [item, amount] of [['Яблоки', '1 кг'], ['Хлеб', '']] as const) {
    await list.getByLabel('Что купить').fill(item);
    await list.getByLabel('Сколько').fill(amount);
    await list.getByRole('button', { name: 'Добавить: Базар' }).click();
  }
  await expect(list).toContainText('осталось 2 из 2');
  await list.getByRole('checkbox', { name: 'Яблоки — 1 кг' }).check();
  await expect(list).toContainText('осталось 1 из 2');
  await list.getByRole('button', { name: 'Убрать купленное' }).click();
  await expect(list.locator('.rows > li')).toHaveCount(1);

  // Everything survives a restart.
  await saved(app);
  await app.reload();
  await tool(app, 'Дневник');
  await expect(block(app, 'Записи')).toContainText('Первый день');
  await expect(block(app, 'Записи')).not.toContainText('Сегодня было спокойно');
  await tool(app, 'Покупки');
  await expect(block(app, 'Базар').locator('.rows > li')).toHaveText(['Хлеб' + 'Удалить']);
  await expect(app.locator('.view')).not.toContainText(BLAME);
  expect(await problemsOn(app)).toEqual([]);
});

test('timeline, achievements and the vision board: from the person and from the records, with a picture kept on the device', async ({ app }) => {
  await start(app);
  await addGoal(app, 'IELTS 7.0');
  const goal = app.locator('.goal');
  await goal.getByRole('button', { name: /Этапы, показатели, история/ }).click();
  await goal.getByRole('button', { name: 'Новый этап' }).click();
  await goal.getByLabel('Что это за этап').fill('Пробный тест');
  await goal.getByRole('button', { name: 'Добавить этап' }).click();
  await goal.getByLabel('Этап достигнут: Пробный тест').check();

  await tool(app, 'Достижения');
  const archive = block(app, 'Архив достижений');
  await expect(archive.locator('.rows > li').first()).toContainText('Пробный тест');
  await expect(archive.locator('.rows > li').first()).toContainText('этап цели');
  await expect(archive.getByRole('button', { name: /^Удалить: Пробный тест/ })).toHaveCount(0);
  const add = block(app, 'Добавить достижение');
  await add.getByLabel('Что произошло').fill('Пробежал 5 км');
  await add.getByLabel('Область').selectOption({ label: 'Спорт' });
  await add.getByRole('button', { name: 'Добавить' }).click();
  await expect(archive).toContainText('Пробежал 5 км');
  await archive.getByLabel('Показывать').selectOption({ label: 'Спорт' });
  await expect(archive.locator('.rows > li')).toHaveCount(1);
  await expect(archive).toContainText('Без баллов, уровней и сравнения');

  await tool(app, 'Хронология');
  const event = block(app, 'Новое событие');
  await event.getByLabel('Что произошло').fill('Начал заниматься каратэ');
  await event.getByLabel('Дата').fill('2027-01-02');
  await event.getByRole('button', { name: 'Добавить в хронологию' }).click();
  const story = block(app, 'Хронология');
  await expect(story.locator('.timeline .rows > li')).toHaveCount(3);
  await expect(story.locator('.timeline .rows > li').first()).toContainText('Начал заниматься каратэ');

  await tool(app, 'Карта целей');
  const card = block(app, 'Новая карточка');
  await card.getByLabel('Цель').selectOption({ label: 'IELTS 7.0' });
  await card.getByLabel('Почему это важно').fill('Учёба за границей');
  await card.getByLabel('Картинка (необязательно)').setInputFiles({ name: 'sea.png', mimeType: 'image/png', buffer: PNG });
  await card.getByRole('button', { name: 'Добавить на карту' }).click();
  const board = app.getByRole('region', { name: 'Образование' });
  await expect(board.locator('.vision-card')).toContainText('IELTS 7.0');
  await expect(board.locator('.vision-card')).toContainText('Учёба за границей');
  await expect(board.locator('.vision-card img')).toBeVisible();
  await saved(app);
  await app.reload();
  await tool(app, 'Карта целей');
  await expect(app.getByRole('region', { name: 'Образование' }).locator('.vision-card img')).toBeVisible();
  for (const width of [320, 768, 1440]) {
    await app.setViewportSize({ width, height: 900 });
    await expectNoSidewaysScroll(app);
  }
  expect(await problemsOn(app)).toEqual([]);
});

test('what if: a change is tried on a copy, nothing moves until "Apply", and recovery days lighten the plan', async ({ app }) => {
  await start(app);
  await addGoal(app, 'Английский');
  await tool(app, 'Что если');
  const form = block(app, 'Что будет, если…');
  await form.getByLabel('Изменение').selectOption({ label: 'Другой дневной лимит нагрузки' });
  await form.getByLabel('Новый лимит, минут в день').fill('30');
  await form.getByRole('button', { name: 'Посмотреть' }).click();
  const result = block(app, 'Что изменится');
  await expect(result).toContainText('Ничего переносить не нужно');
  await result.getByRole('button', { name: 'Ничего не менять' }).click();
  await expect(result).toHaveCount(0);

  await form.getByLabel('Изменение').selectOption({ label: 'Несколько дней восстановления' });
  await form.getByLabel('Сколько дней, начиная с сегодня').selectOption({ index: 1 });
  await form.getByRole('button', { name: 'Посмотреть' }).click();
  await expect(result).toBeVisible();
  await expect(result).toContainText('Применяется ровно то, что показано выше.');
  // Before "Apply" the day is still a normal one.
  await openView(app, 'Главная');
  await expect(app.locator('.tag.mode')).toHaveCount(0);
  await tool(app, 'Что если');
  await form.getByLabel('Изменение').selectOption({ label: 'Несколько дней восстановления' });
  await form.getByRole('button', { name: 'Посмотреть' }).click();
  await result.getByRole('button', { name: 'Применить' }).click();
  await expect(form.getByRole('status')).toContainText('Изменения применены');
  await openView(app, 'Главная');
  await expect(app.locator('.tag.mode')).toHaveText('восстановление');
  await expect(app.locator('.view')).not.toContainText(BLAME);
});

test('search and commands: Ctrl+K from anywhere, results from every section, a thought caught on the way', async ({ app }) => {
  await start(app);
  await addGoal(app, 'Физика');
  await tool(app, 'Решения');
  await block(app, 'Новое решение').getByLabel('Что решаю').fill('Репетитор по физике');
  await block(app, 'Новое решение').getByRole('button', { name: 'Сохранить' }).click();
  await openView(app, 'Главная');

  await app.keyboard.press('Control+k');
  const dialog = app.getByRole('dialog', { name: 'Поиск и команды' });
  const field = dialog.getByRole('combobox', { name: 'Найти или выполнить' });
  await expect(field).toBeFocused();
  await field.fill('физик');
  const options = dialog.getByRole('option');
  await expect(options.filter({ hasText: 'Репетитор по физике' })).toContainText('решение');
  await expect(options.filter({ hasText: /^Физика/ }).first()).toContainText('цель');
  expect(await problemsOn(app)).toEqual([]);
  // Arrow keys move the choice; Enter opens it.
  const target = options.filter({ hasText: 'Репетитор по физике' });
  for (let i = 0; i < 10 && (await target.getAttribute('aria-selected')) !== 'true'; i++) await field.press('ArrowDown');
  await field.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(app.getByRole('heading', { name: 'Решение', exact: true })).toBeVisible();
  await expect(app.getByLabel('Что решаю')).toHaveValue('Репетитор по физике');

  // A thought written from the search field, without leaving the screen.
  await app.keyboard.press('Control+k');
  await field.fill('Купить новую форму');
  await options.filter({ hasText: 'Записать мысль: «Купить новую форму»' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Мысль записана.');
  await field.press('Escape');
  await expect(dialog).toHaveCount(0);
  await tool(app, 'Мысли');
  await expect(block(app, 'Записанные мысли')).toContainText('Купить новую форму');

  // The diary is not searched unless allowed on this device.
  await tool(app, 'Дневник');
  await block(app, 'Новая запись').getByLabel('Текст').fill('Секретная мысль про физику');
  await block(app, 'Новая запись').getByRole('button', { name: 'Сохранить' }).click();
  await app.keyboard.press('Control+k');
  await field.fill('секретная');
  // Only the two ways to write the text down are offered; no result comes from the diary.
  await expect(options).toHaveCount(2);
  await expect(options.filter({ hasText: 'дневник' })).toHaveCount(0);
  await expect(dialog).toContainText('Дневник в поиске не участвует');
  await field.press('Escape');
  await block(app, 'Записи').getByLabel('Искать в дневнике через общий поиск (на этом устройстве)').check();
  await app.keyboard.press('Control+k');
  await field.fill('секретная');
  await expect(options.first()).toContainText('дневник');
  await field.press('Escape');

  // A command: the dark theme, from the search field.
  await app.keyboard.press('Control+k');
  await field.fill('тема тёмная');
  await field.press('Enter');
  await expect(app.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('smart recovery: after a low energy mark the home screen offers a lighter day, once, and changes nothing by itself', async ({ app }) => {
  await start(app);
  await addGoal(app, 'Английский');
  await openView(app, 'Главная');
  await expect(app.getByRole('region', { name: 'Восстановление' })).toHaveCount(0);
  await openView(app, 'Личное');
  await pick(app, 'Самочувствие');
  const form = block(app, 'Запись за день');
  await form.getByLabel('Силы').selectOption({ label: 'Мало сил' });
  await form.getByRole('button', { name: 'Сохранить запись' }).click();
  await openView(app, 'Главная');
  const hint = app.getByRole('region', { name: 'Восстановление' });
  await expect(hint).toContainText('сил мало');
  await hint.getByRole('button', { name: 'Посмотреть день полегче' }).click();
  const plans = app.getByRole('dialog', { name: 'Планы изменились' });
  await expect(plans.getByRole('radio', { name: 'Мало сил или времени' })).toBeChecked();
  await plans.getByRole('button', { name: 'Закрыть' }).click();
  await expect(app.locator('.tag.mode')).toHaveCount(0);
  await hint.getByRole('button', { name: 'Не сейчас' }).click();
  await expect(hint).toHaveCount(0);
  await saved(app);
  await app.reload();
  await expect(app.getByRole('region', { name: 'Восстановление' })).toHaveCount(0);
  await openCalendar(app, 'День');
});

test('every tool passes the WCAG checks in light and dark themes, fits every width, and search opens from the menu', async ({ app }, testInfo) => {
  test.slow();
  await start(app);
  await addGoal(app, 'Английский');
  const tabs = ['Мысли', 'Дневник', 'Решения', 'Хронология', 'Достижения', 'Письма в будущее', 'Карта целей', 'Что если', 'Покупки'];
  const found: Record<string, string[]> = {};
  for (const theme of ['Светлая', 'Тёмная']) {
    await openView(app, 'Настройки');
    await pick(app, new RegExp(`^${theme}$`));
    for (const name of tabs) {
      await tool(app, name);
      const problems = await problemsOn(app);
      if (problems.length > 0) found[`${name}, ${theme}`] = problems;
    }
  }
  expect(found).toEqual({});
  if (testInfo.project.name === 'desktop') {
    for (const width of [320, 390, 768, 1440, 3840]) {
      await app.setViewportSize({ width, height: 900 });
      for (const name of tabs) {
        await tool(app, name);
        await expectNoSidewaysScroll(app);
      }
    }
    await app.setViewportSize({ width: 1280, height: 900 });
  }
  // The menu's "Search" opens the same dialog; on a phone it is under "More".
  if (testInfo.project.name === 'phone') await app.locator('.nav').getByRole('button', { name: 'Ещё' }).click();
  await app.locator('.nav').getByRole('button', { name: 'Поиск' }).click();
  await expect(app.getByRole('dialog', { name: 'Поиск и команды' })).toBeVisible();
});
