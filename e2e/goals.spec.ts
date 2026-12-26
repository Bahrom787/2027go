import type { Page } from '@playwright/test';
import { addGoal, expect, expectNoSidewaysScroll, openCalendar, openView, saved, test } from './support';

const pick = (page: Page, name: string | RegExp) => page.locator('.segmented label').filter({ hasText: name }).click();
const card = (page: Page, title: string) => page.locator('.goal', { has: page.getByRole('heading', { name: title, exact: true }) });
async function startWithGoal(page: Page, title = 'Английский') {
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
  await addGoal(page, title);
}
const block = (page: Page, title: string) => page.locator('.study-block', { has: page.getByRole('heading', { name: title, exact: true }) });

test('stages of a goal: weights, steps, a guide day in the calendar and on the home screen, reached without any penalty', async ({ app }) => {
  await startWithGoal(app);
  const goal = card(app, 'Английский');
  // Time, stages and indicators are three separate measures; with no stages the app says there is no data.
  await expect(goal).toContainText('Этапы не заданы — нет данных.');
  await goal.getByRole('button', { name: 'Этапы, показатели, история: Английский' }).click();
  const details = goal.locator('.goal-details');

  await details.getByRole('button', { name: 'Новый этап' }).click();
  await details.getByRole('button', { name: 'Добавить этап' }).click();
  await expect(details.getByRole('alert')).toContainText('Назовите этап');
  await details.getByLabel('Что это за этап').fill('Пробный экзамен');
  await details.getByLabel('К какому дню').fill('2027-01-08');
  await details.getByLabel('Вес этапа').selectOption('3');
  await details.getByRole('button', { name: 'Добавить этап' }).click();
  await details.getByRole('button', { name: 'Новый этап' }).click();
  await details.getByLabel('Что это за этап').fill('Словарь на 500 слов');
  await details.getByRole('button', { name: 'Добавить этап' }).click();
  await expect(details.locator('.milestones > li')).toHaveCount(2);
  await expect(goal).toContainText('Достигнуто этапов: 0 из 2');

  // Steps inside a stage.
  await details.getByLabel('Новый шаг этапа «Пробный экзамен»').fill('Записаться');
  await details.getByLabel('Новый шаг этапа «Пробный экзамен»').press('Enter');
  await details.locator('.checklist').getByRole('checkbox', { name: 'Записаться' }).check();
  await expect(details.locator('.checklist label.done')).toHaveText('Записаться');

  // The stage shows on the home screen, in its calendar day and on the month page, as a guide and not as an alarm.
  await openView(app, 'Главная');
  const deadlines = app.locator('.tile', { has: app.getByRole('heading', { name: 'Дедлайны' }) });
  await expect(deadlines).toContainText('Пробный экзамен');
  await expect(deadlines).toContainText('этап цели «Английский»');
  await app.goto('/#/calendar/2027-01-08/day');
  const inDay = app.locator('.slot', { has: app.getByRole('heading', { name: 'Этапы целей' }) });
  await expect(inDay).toContainText('Пробный экзамен');
  await app.goto('/#/calendar/2027-01-08/month');
  await expect(app.locator('.panel', { hasText: 'Этапы с ориентиром в этом месяце' })).toContainText('Пробный экзамен');
  await app.goto('/#/calendar/2027-01-08/day');
  await inDay.getByRole('button', { name: 'К целям' }).click();

  // Reaching the heavier stage is three quarters of the way by weight.
  await goal.getByRole('button', { name: 'Этапы, показатели, история: Английский' }).click();
  await details.getByLabel('Этап достигнут: Пробный экзамен').check();
  await expect(goal).toContainText('Достигнуто этапов: 1 из 2');
  await expect(goal.getByRole('progressbar', { name: 'Этапы цели «Английский»' })).toHaveAttribute('aria-valuenow', '75');
  await expect(details.locator('.milestones > li').first()).toContainText('достигнут 4 января');
  await expect(details.locator('.goal-history')).toContainText('Достигнут этап: Пробный экзамен');
  await openView(app, 'Главная');
  await expect(deadlines).not.toContainText('Пробный экзамен');

  // A stage can be changed, unmarked and removed.
  await openView(app, 'Цели');
  await goal.getByRole('button', { name: 'Этапы, показатели, история: Английский' }).click();
  await details.getByRole('button', { name: 'Изменить: Словарь на 500 слов' }).click();
  await details.getByLabel('Что это за этап').fill('Словарь на 600 слов');
  await details.getByRole('button', { name: 'Сохранить этап' }).click();
  await expect(details.locator('.milestones > li').nth(1)).toContainText('Словарь на 600 слов');
  await details.getByLabel('Этап достигнут: Пробный экзамен').uncheck();
  await expect(goal).toContainText('Достигнуто этапов: 0 из 2');
  await details.getByRole('button', { name: 'Убрать: Словарь на 600 слов' }).click();
  await expect(details.locator('.milestones > li')).toHaveCount(1);
  await expectNoSidewaysScroll(app);
  await saved(app);
});

test('indicators of a goal: a number with a start and a target, one value a day, a chart from real entries', async ({ app }) => {
  await startWithGoal(app, 'SAT');
  const goal = card(app, 'SAT');
  await goal.getByRole('button', { name: 'Этапы, показатели, история: SAT' }).click();
  const details = goal.locator('.goal-details');
  await details.getByRole('button', { name: 'Новый показатель' }).click();
  await details.getByLabel('Что измеряем').fill('Балл');
  await details.getByLabel('Единица').fill('баллов');
  await details.getByLabel('Сейчас', { exact: true }).fill('1100');
  await details.getByLabel('Цель', { exact: true }).fill('1100');
  await details.getByRole('button', { name: 'Добавить показатель' }).click();
  await expect(details.getByRole('alert')).toContainText('совпадают');
  await details.getByLabel('Цель', { exact: true }).fill('1400');
  await details.getByRole('button', { name: 'Добавить показатель' }).click();
  const metric = details.locator('.metrics > li');
  await expect(metric).toContainText('Значений пока нет — нет данных.');
  await expect(metric.locator('.metric-chart')).toHaveCount(0);

  await metric.getByLabel('Новое значение показателя «Балл»').fill('1150');
  await metric.getByRole('button', { name: 'Записать' }).click();
  await metric.getByLabel('Новое значение показателя «Балл»').fill('1175');
  await metric.getByRole('button', { name: 'Записать' }).click();
  await expect(metric).toContainText('Сейчас 1 175 баллов (запись от 4 января)');
  await expect(metric.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
  await expect(goal.locator('.goal-metrics')).toContainText('сейчас 1 175 баллов, цель 1 400 баллов');
  // The next day a second entry appears, and with two entries the chart is drawn.
  await app.clock.fastForward('24:00:00');
  await metric.getByLabel('Новое значение показателя «Балл»').fill('1250');
  await metric.getByRole('button', { name: 'Записать' }).click();
  await expect(metric.getByRole('img', { name: 'График показателя «Балл», записей: 2' })).toBeVisible();
  await expect(metric.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
  await expect(details.locator('.goal-history')).toContainText('Записано значение — Балл: 1250 баллов');

  await details.getByRole('button', { name: 'Изменить: Балл' }).click();
  await details.getByLabel('Цель', { exact: true }).fill('1500');
  await details.getByRole('button', { name: 'Сохранить показатель' }).click();
  await expect(metric).toContainText('от 1 100 баллов к 1 500 баллов');
  await expectNoSidewaysScroll(app);
  await details.getByRole('button', { name: 'Убрать: Балл' }).click();
  await expect(details.locator('.metrics > li')).toHaveCount(0);
});

test('pause, resume, reach and archive: the schedule changes only after a preview is confirmed, and done work stays', async ({ app }) => {
  await startWithGoal(app);
  await openCalendar(app, 'День');
  await app.getByRole('checkbox', { name: 'Отметить выполненной: Английский' }).first().check();
  await openView(app, 'Цели');
  const goal = card(app, 'Английский');
  await expect(goal).toContainText('1 из 156 занятий');

  // The preview names what leaves the schedule; cancelling changes nothing.
  await goal.getByRole('button', { name: 'Поставить на паузу: Английский' }).click();
  const ask = goal.locator('.confirm');
  await expect(ask).toContainText('155 будущих занятий');
  await expect(ask).toContainText('Расписание изменится только после подтверждения');
  await ask.getByRole('button', { name: 'Отмена' }).click();
  await app.goto('/#/calendar/2027-01-06/day');
  await expect(app.getByRole('checkbox', { name: 'Отметить выполненной: Английский' }).first()).toBeVisible();

  await openView(app, 'Цели');
  await goal.getByRole('button', { name: 'Поставить на паузу: Английский' }).click();
  await ask.getByRole('button', { name: 'Подтвердить' }).click();
  await expect(app.locator('.goals > li')).toHaveCount(0);
  await pick(app, /^На паузе · 1$/);
  await expect(goal).toContainText('На паузе');
  // What was done stays; the rest is not counted against the person.
  await expect(goal).toContainText('Сделано 30 мин');
  await expect(goal).toContainText('1 занятие');
  await expect(goal).not.toContainText('без отметки');
  await expect(goal).not.toContainText('%');
  await app.goto('/#/calendar/2027-01-06/day');
  await expect(app.getByRole('checkbox', { name: 'Отметить выполненной: Английский' })).toHaveCount(0);
  await openView(app, 'Главная');
  await expect(app.locator('.mini-goals')).toHaveCount(0);

  // Coming back: the preview says how many sessions return, then they are in the calendar again.
  await openView(app, 'Цели');
  await pick(app, /^На паузе · 1$/);
  await goal.getByRole('button', { name: 'Возобновить: Английский' }).click();
  await expect(ask).toContainText('Вернётся занятий');
  await ask.getByRole('button', { name: 'Подтвердить' }).click();
  // With no goal at rest the filter is gone and the list shows the goals in progress.
  await expect(app.locator('.segmented label').filter({ hasText: /^На паузе/ })).toHaveCount(0);
  await expect(goal).toContainText('1 из 156 занятий');
  await app.goto('/#/calendar/2027-01-06/day');
  await expect(app.getByRole('checkbox', { name: 'Отметить выполненной: Английский' }).first()).toBeVisible();

  // Reached, then archived, then brought back; the history keeps every step.
  await openView(app, 'Цели');
  await goal.getByRole('button', { name: 'Цель достигнута: Английский' }).click();
  await ask.getByRole('button', { name: 'Подтвердить' }).click();
  await pick(app, /^Достигнутые · 1$/);
  await expect(goal).toContainText('Достигнута');
  await goal.getByRole('button', { name: 'В архив: Английский' }).click();
  await expect(ask).toContainText('ничего: будущих занятий нет');
  await ask.getByRole('button', { name: 'Подтвердить' }).click();
  await pick(app, /^Архив · 1$/);
  await goal.getByRole('button', { name: 'Этапы, показатели, история: Английский' }).click();
  await expect(goal.locator('.goal-history li')).toHaveCount(5);
  await expect(goal.locator('.goal-history li').first()).toContainText('Перенесена в архив');
  await goal.getByRole('button', { name: 'Вернуть в работу: Английский' }).click();
  await ask.getByRole('button', { name: 'Подтвердить' }).click();
  await expect(app.locator('.segmented label').filter({ hasText: /^Архив/ })).toHaveCount(0);
  await expect(goal).toContainText('1 из 156 занятий');

  // The state survives a restart.
  await goal.getByRole('button', { name: 'Поставить на паузу: Английский' }).click();
  await ask.getByRole('button', { name: 'Подтвердить' }).click();
  await saved(app);
  await app.reload();
  await openView(app, 'Цели');
  await pick(app, /^На паузе · 1$/);
  await expect(goal).toContainText('На паузе');
  await expectNoSidewaysScroll(app);
});

test('week and month reviews: numbers from real records, "no data" where there is none, own words saved, no blame', async ({ app }) => {
  await startWithGoal(app);
  // Opened from the home tile, the review of the running week shows the plan.
  await openView(app, 'Главная');
  const tile = app.locator('.tile', { has: app.getByRole('heading', { name: 'Неделя в цифрах' }) });
  await expect(tile).toContainText('0 мин из 1 ч 30 мин');
  await tile.getByRole('button', { name: 'Обзор недели' }).click();
  await expect(app.locator('.review-title')).toHaveText('4 января — 10 января');
  await expect(app.locator('.review')).toContainText('Период ещё идёт');
  const plan = block(app, 'План и сделанное');
  await expect(plan).toContainText('0 из 3');
  const life = block(app, 'Учёба, сон, тренировки, отдых');
  await expect(life.locator('.facts li').filter({ hasText: 'Сон' })).toContainText('Нет данных');
  await expect(life.locator('.facts li').filter({ hasText: 'Тренировки' })).toContainText('Нет данных');
  await expect(life).toContainText('Отдых — часть расписания');

  // A done session and a reached stage appear in the numbers.
  await openCalendar(app, 'День');
  await app.getByRole('checkbox', { name: 'Отметить выполненной: Английский' }).first().check();
  await openView(app, 'Цели');
  await pick(app, /^Цели$/);
  const goal = card(app, 'Английский');
  await goal.getByRole('button', { name: 'Этапы, показатели, история: Английский' }).click();
  await goal.getByRole('button', { name: 'Новый этап' }).click();
  await goal.getByLabel('Что это за этап').fill('Первая глава');
  await goal.getByRole('button', { name: 'Добавить этап' }).click();
  await goal.getByLabel('Этап достигнут: Первая глава').check();

  // From the calendar week, the same review opens.
  await openCalendar(app, 'Неделя');
  await app.getByRole('button', { name: 'Обзор недели' }).click();
  await expect(plan).toContainText('30 мин из 1 ч 30 мин');
  await expect(plan).toContainText('1 из 3');
  const goals = block(app, 'Цели');
  await expect(goals).toContainText('Достигнутые этапы');
  await expect(goals).toContainText('Первая глава');
  const ahead = block(app, 'Следующая неделя');
  await expect(ahead).toContainText('Запланировано 1 ч 30 мин из');

  // A week later the first week is over: what is left is "unmarked", with a choice and no reproach.
  await app.clock.fastForward(8 * 24 * 3600 * 1000);
  await expect(app.locator('.review')).toContainText('Обзор необязателен');
  await expect(plan.locator('.facts li').filter({ hasText: 'Осталось без отметки' })).toContainText('2 занятия');
  await expect(plan).toContainText('можно перенести на удобный день или отпустить');
  await expect(app.locator('.review')).not.toContainText(/пропущен|провал|штраф|плохо|отста|должн|не справ|виноват/i);

  // Own words: optional, saved, shown in the list, removable.
  const own = block(app, 'Свои слова');
  await expect(own.getByRole('button', { name: 'Сохранить обзор' })).toBeDisabled();
  await own.getByLabel('Что получилось и что порадовало').fill('Выспался и дочитал главу');
  await own.getByLabel('Что хочется изменить на следующей неделе').fill('Меньше задач в среду');
  await own.getByRole('button', { name: 'Сохранить обзор' }).click();
  await expect(own.getByRole('status')).toHaveText('Обзор сохранён.');
  const history = block(app, 'Сохранённые обзоры');
  await expect(history.locator('.rows > li')).toContainText('4 января — 10 января');

  // An empty week says so; the month review counts the same records.
  await app.getByRole('button', { name: 'Следующий период' }).click();
  await app.getByRole('button', { name: 'Следующий период' }).click();
  await app.getByRole('button', { name: 'Следующий период' }).click();
  await expect(app.locator('.review')).toContainText('Этот период ещё не начался');
  await pick(app, /^Месяц$/);
  await expect(app.locator('.review-title')).toHaveText('Январь');
  await expect(plan).toContainText('1 из 12');
  await expect(goals).toContainText('Первая глава');
  await own.getByLabel('Что было трудно').fill('Много контрольных');
  await own.getByRole('button', { name: 'Сохранить обзор' }).click();
  await expect(history.locator('.rows > li')).toHaveCount(2);
  await app.getByRole('button', { name: 'Предыдущий период' }).isDisabled();

  // The month review also opens from the month page of the calendar.
  await openCalendar(app, 'Месяц');
  await app.getByRole('button', { name: 'Обзор месяца' }).click();
  await expect(own.getByLabel('Что было трудно')).toHaveValue('Много контрольных');
  await history.getByRole('button', { name: /^4 января — 10 января/ }).click();
  await expect(own.getByLabel('Что получилось и что порадовало')).toHaveValue('Выспался и дочитал главу');
  await saved(app);
  await app.reload();
  await openView(app, 'Цели');
  await pick(app, /^Обзоры$/);
  await expect(history.locator('.rows > li')).toHaveCount(2);
  await history.getByRole('button', { name: /^4 января — 10 января/ }).click();
  await own.getByRole('button', { name: 'Удалить обзор' }).click();
  await expect(history.locator('.rows > li')).toHaveCount(1);
  await expectNoSidewaysScroll(app);
});

test('a week with nothing recorded shows "no data" and never invents numbers', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await openView(app, 'Цели');
  await pick(app, /^Обзоры$/);
  await expect(block(app, 'План и сделанное')).toContainText('Нет данных');
  await expect(block(app, 'Цели')).toContainText('Нет данных');
  await expect(block(app, 'План и сделанное').getByRole('progressbar')).toHaveCount(0);
});

test('goals, reviews and analytics fit every width from 320 to 3840 px', async ({ app }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'widths are set by hand');
  await startWithGoal(app, 'Подготовка к вступительным экзаменам в университет');
  const goal = card(app, 'Подготовка к вступительным экзаменам в университет');
  await goal.getByRole('button', { name: /Этапы, показатели, история/ }).click();
  await goal.getByRole('button', { name: 'Новый этап' }).click();
  await goal.getByLabel('Что это за этап').fill('Очень длинное название этапа, которое не помещается в одну строку на телефоне');
  await goal.getByLabel('К какому дню').fill('2027-03-01');
  await goal.getByRole('button', { name: 'Добавить этап' }).click();
  await goal.getByRole('button', { name: 'Новый показатель' }).click();
  await goal.getByLabel('Что измеряем').fill('Количество решённых вариантов');
  await goal.getByLabel('Сейчас', { exact: true }).fill('0');
  await goal.getByLabel('Цель', { exact: true }).fill('40');
  await goal.getByRole('button', { name: 'Добавить показатель' }).click();
  await goal.getByRole('button', { name: /Поставить на паузу/ }).click();
  for (const width of [320, 390, 768, 1440, 3840]) {
    await app.setViewportSize({ width, height: 900 });
    await expectNoSidewaysScroll(app);
    await pick(app, /^Обзоры$/);
    await expectNoSidewaysScroll(app);
    for (const kind of ['День', 'Месяц', 'Квартал', 'Год']) {
      await pick(app, new RegExp(`^${kind}$`));
      await expectNoSidewaysScroll(app);
    }
    await pick(app, /^Неделя$/);
    await pick(app, /^Аналитика$/);
    await expectNoSidewaysScroll(app);
    await app.getByRole('button', { name: 'Настроить блоки' }).click();
    await expectNoSidewaysScroll(app);
    await app.getByRole('button', { name: 'Настроить блоки' }).click();
    await pick(app, /^Цели$/);
  }
});
