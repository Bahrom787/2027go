import type { Page } from '@playwright/test';
import { addGoal, expect, expectNoSidewaysScroll, openCalendar, saved, test } from './support';

const pick = (page: Page, name: string) => page.locator('.segmented label').filter({ hasText: new RegExp(`^${name}$`) }).click();
const block = (page: Page, title: string) => page.locator('.study-block', { has: page.getByRole('heading', { name: title, exact: true }) });
async function openLife(page: Page, tab?: string) {
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
  await page.getByRole('button', { name: 'Личное' }).click();
  if (tab) await pick(page, tab);
}
async function newHabit(page: Page, title: string, fill?: (dialog: ReturnType<Page['getByRole']>) => Promise<void>) {
  await block(page, 'Сегодня').getByRole('button', { name: 'Новая привычка' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Что за привычка').fill(title);
  if (fill) await fill(dialog);
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
}

test('a habit is marked from the habits page, the home screen and the calendar day; a past day can be marked too', async ({ app }) => {
  await openLife(app);
  await expect(block(app, 'Сегодня')).toContainText('Привычек пока нет.');
  await block(app, 'Сегодня').getByRole('button', { name: 'Новая привычка' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Напишите, что за привычка.');
  await dialog.getByLabel('Что за привычка').fill('Чтение');
  await dialog.getByLabel('Время', { exact: true }).fill('20:00');
  await dialog.getByLabel('С какого дня').fill('2027-01-01');
  await dialog.getByRole('button', { name: 'Добавить шаг' }).click();
  await dialog.getByLabel('Шаг 1: что считается выполнением').fill('10 страниц');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();

  const today = block(app, 'Сегодня');
  await expect(today.locator('.rows > li')).toContainText('20:00 · 10 страниц');
  await today.getByRole('checkbox', { name: 'Отметить: Чтение' }).check();
  const habit = block(app, 'Чтение');
  await expect(habit).toContainText('Каждый день');
  await expect(habit).toContainText('Отмечено за 5 недель: 1.');
  // Saturday, 2 January was not marked: it is simply open and can be marked afterwards.
  await habit.getByRole('button', { name: '2 января: не отмечено', exact: true }).click();
  await expect(habit.getByRole('button', { name: '2 января: отмечено', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(habit).toContainText('Отмечено за 5 недель: 2.');
  await expect(app.locator('.study-view')).not.toContainText(/пропущен|провал|серия прервана|штраф начислен/i);
  await expectNoSidewaysScroll(app);

  await app.getByRole('button', { name: 'Главная' }).click();
  const tile = app.locator('.tile', { hasText: 'Привычки сегодня' });
  await expect(tile.getByRole('checkbox', { name: 'Снять отметку: Чтение' })).toBeChecked();
  await tile.getByRole('checkbox', { name: 'Снять отметку: Чтение' }).uncheck();
  await openCalendar(app, 'День');
  const inDay = app.locator('.slot', { has: app.getByRole('heading', { name: 'Привычки', exact: true }) });
  await inDay.getByRole('checkbox', { name: 'Отметить: Чтение' }).check();
  await saved(app);
  await app.reload();
  await expect(inDay.getByRole('checkbox', { name: 'Снять отметку: Чтение' })).toBeChecked();
  // A habit takes no time from the plan: the day's load stays empty.
  await expect(app.locator('.block.task')).toHaveCount(0);
});

test('flexible rhythm: weekdays, a few times a week, every few days; a pause asks for nothing and resumes', async ({ app }) => {
  await openLife(app);
  await newHabit(app, 'Плавание', async (dialog) => {
    await dialog.getByLabel('Как часто').selectOption({ label: 'Несколько раз в неделю' });
    await dialog.getByLabel('Сколько раз в неделю').fill('9');
    await dialog.getByRole('button', { name: 'Сохранить' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Проверьте периодичность');
    await dialog.getByLabel('Сколько раз в неделю').fill('2');
  });
  await newHabit(app, 'Растяжка', async (dialog) => {
    await dialog.getByLabel('Как часто').selectOption({ label: 'По дням недели' });
    // Monday, Wednesday and Friday are preset; today is Monday. Leave only Tuesday.
    for (const name of ['Пн', 'Ср', 'Пт']) await dialog.getByRole('checkbox', { name }).uncheck({ force: true });
    await dialog.getByRole('checkbox', { name: 'Вт' }).check({ force: true });
  });
  await newHabit(app, 'Полив цветов', async (dialog) => {
    await dialog.getByLabel('Как часто').selectOption({ label: 'Раз в несколько дней' });
    await dialog.getByLabel('Раз в сколько дней').fill('3');
  });
  const today = block(app, 'Сегодня');
  await expect(today.locator('.rows > li strong')).toHaveText(['Плавание', 'Полив цветов']);
  await expect(block(app, 'Плавание')).toContainText('2 раза в неделю');
  await expect(block(app, 'Растяжка')).toContainText('Вт');
  await expect(block(app, 'Полив цветов')).toContainText('раз в 3 дня');
  await today.getByRole('checkbox', { name: 'Отметить: Плавание' }).check();
  await expect(today).toContainText('на этой неделе 1 из 2');

  await block(app, 'Плавание').getByRole('button', { name: 'Изменить привычку: Плавание' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Приостановить' }).click();
  await expect(block(app, 'Плавание')).toContainText('На паузе.');
  await openCalendar(app, 'День');
  await app.goto('/#/calendar/2027-01-05/day');
  const inDay = app.locator('.slot', { has: app.getByRole('heading', { name: 'Привычки', exact: true }) });
  await expect(inDay.locator('.rows > li strong')).toHaveText(['Растяжка']);
  await app.getByRole('button', { name: 'Личное' }).click();
  await block(app, 'Плавание').getByRole('button', { name: 'Изменить привычку: Плавание' }).click();
  await dialog.getByRole('button', { name: 'Возобновить' }).click();
  await expect(block(app, 'Плавание')).not.toContainText('На паузе');
  // The mark made before the pause is still there.
  await expect(block(app, 'Сегодня')).toContainText('на этой неделе 1 из 2');

  await block(app, 'Полив цветов').getByRole('button', { name: 'Изменить привычку: Полив цветов' }).click();
  await dialog.getByRole('button', { name: 'В архив' }).click();
  await expect(block(app, 'Архив привычек')).toContainText('Полив цветов');
  await block(app, 'Архив привычек').getByRole('button', { name: 'Изменить привычку: Полив цветов' }).click();
  await dialog.getByRole('button', { name: 'Удалить' }).click();
  await dialog.getByRole('button', { name: 'Да, удалить' }).click();
  await expect(app.getByText('Полив цветов')).toHaveCount(0);
  await expectNoSidewaysScroll(app);
});

test('a habit with a time reminds silently at that time', async ({ app }) => {
  await openLife(app);
  await newHabit(app, 'Вода', async (dialog) => {
    await dialog.getByLabel('Время', { exact: true }).fill('10:00');
    await dialog.getByLabel('Напоминать в это время, без звука').check();
  });
  const toast = app.locator('.toast');
  await expect(toast).toContainText('Сейчас: Вода');
  await toast.getByRole('button', { name: 'Закрыть' }).click();
  await expect(toast).toHaveCount(0);
});

test('wellbeing journal: a private entry per day, summaries that can be switched off, and a kind word after hard days', async ({ app }) => {
  await openLife(app, 'Самочувствие');
  const form = block(app, 'Запись за день');
  await expect(form.getByRole('button', { name: 'Сохранить запись' })).toBeDisabled();
  await form.getByLabel('Настроение').selectOption({ label: 'Хорошо' });
  await form.getByLabel('Силы').selectOption({ label: 'Мало сил' });
  await form.getByLabel('Что было хорошего').fill('Прогулка с другом');
  await form.getByRole('button', { name: 'Сохранить запись' }).click();
  await expect(form.getByRole('status')).toHaveText('Сохранено');
  await expect(form).toContainText('хранятся только на этом устройстве');
  const recent = block(app, 'Последние записи');
  await expect(recent.locator('.rows > li').first()).toContainText('Хорошо · Мало сил');
  await expect(recent).toContainText('Записей за две недели: 1. Чаще всего вы отмечали: «Хорошо».');
  await expect(recent).toContainText('не оставайтесь с этим одни');

  // Changing the same day edits the entry instead of adding another.
  await form.getByLabel('Мысли').fill('Надо раньше ложиться.');
  await form.getByRole('button', { name: 'Сохранить запись' }).click();
  await expect(recent.locator('.rows > li')).toHaveCount(1);

  for (const date of ['2027-01-03', '2027-01-02', '2027-01-01', '2026-12-31']) {
    await form.getByLabel('День').fill(date);
    await form.getByLabel('Настроение').selectOption({ label: 'Тяжело' });
    await form.getByRole('button', { name: 'Сохранить запись' }).click();
  }
  await expect(recent).not.toContainText('стоит поговорить с человеком');
  await form.getByLabel('День').fill('2026-12-30');
  await form.getByLabel('Настроение').selectOption({ label: 'Очень тяжело' });
  await form.getByRole('button', { name: 'Сохранить запись' }).click();
  await expect(recent).toContainText('стоит поговорить с человеком, которому вы доверяете');

  await recent.getByLabel('Показывать сводки и графики в этом разделе').uncheck();
  await expect(recent).not.toContainText('Записей за две недели');
  await saved(app);
  await app.reload();
  await pick(app, 'Самочувствие');
  await expect(block(app, 'Запись за день').getByLabel('Мысли')).toHaveValue('Надо раньше ложиться.');
  await expect(block(app, 'Последние записи').locator('.rows > li')).toHaveCount(6);
  await block(app, 'Последние записи').getByRole('button', { name: 'Удалить запись за 30 декабря' }).click();
  await expect(block(app, 'Последние записи').locator('.rows > li')).toHaveCount(5);
  await expectNoSidewaysScroll(app);
});

test('sleep log: one entry per night, averages against the target, and advice that never cuts sleep', async ({ app }) => {
  await openLife(app, 'Сон и отдых');
  const log = block(app, 'Записать ночь');
  await expect(block(app, 'Сон')).toContainText('Ночей пока не записано.');
  await log.getByLabel('Отбой').fill('23:30');
  await log.getByLabel('Подъём').fill('06:30');
  await expect(log).toContainText('Сон: 7 ч');
  await log.getByLabel('Отдых днём, минут').fill('900');
  await log.getByRole('button', { name: 'Записать' }).click();
  await expect(log.getByRole('alert')).toBeVisible();
  await log.getByLabel('Отдых днём, минут').fill('20');
  await log.getByLabel('Как спалось').selectOption({ label: 'Хороший сон' });
  await log.getByRole('button', { name: 'Записать' }).click();
  const summary = block(app, 'Сон');
  await expect(summary).toContainText('цель 8 ч');
  await expect(summary).toContainText('В среднем за 7 дней: 7 ч (ночей: 1).');
  await expect(summary.locator('.rows > li')).toContainText('23:30 – 06:30 · Хороший сон · днём 20 мин');
  await expect(summary.getByRole('img')).toBeVisible();

  // The same night again replaces the entry.
  await log.getByLabel('Отбой').fill('00:30');
  await log.getByRole('button', { name: 'Обновить запись' }).click();
  await expect(summary.locator('.rows > li')).toHaveCount(1);
  await expect(summary).toContainText('В среднем за 7 дней: 6 ч (ночей: 1).');
  const protect = block(app, 'Что мешает сну');
  await expect(protect).not.toContainText('меньше цели');
  for (const date of ['2027-01-03', '2027-01-02']) {
    await log.getByLabel('Утро какого дня').fill(date);
    await log.getByLabel('Отбой').fill('00:30');
    await log.getByLabel('Подъём').fill('06:30');
    await log.getByRole('button', { name: 'Записать' }).click();
  }
  await expect(protect).toContainText('вы спали в среднем 6 ч — меньше цели 8 ч');
  await expect(protect).toContainText('Сокращать сон приложение не предлагает');
  await pick(app, 'Нагрузка');
  await expect(block(app, 'Что можно облегчить')).toContainText('Освободите вечер');
  await expect(block(app, 'Что можно облегчить')).toContainText('Ни один совет не предлагает спать меньше');
  await expectNoSidewaysScroll(app);
});

test('load analysis reads the real plan; a recovery day is previewed first and changes nothing until confirmed', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await addGoal(app, 'Английский');
  await app.getByRole('button', { name: 'Личное' }).click();
  await pick(app, 'Нагрузка');
  const load = block(app, 'Нагрузка на две недели');
  await expect(load).toContainText('Эта неделя: запланировано');
  await expect(block(app, 'Что можно облегчить')).toContainText('План помещается в ваши лимиты');

  const recovery = block(app, 'Режим восстановления');
  await recovery.getByRole('button', { name: 'Нужен день восстановления' }).click();
  const dialog = app.getByRole('dialog');
  await expect(dialog.getByRole('radio', { name: 'Нужен отдых' })).toBeChecked();
  await expect(dialog.getByText('«Английский»: пн, 4 янв. → вт, 5 янв.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Отмена' }).click();
  await expect(recovery).not.toContainText('Облегчённые дни впереди');

  await recovery.getByRole('button', { name: 'Нужен день восстановления' }).click();
  await dialog.getByRole('button', { name: 'Применить' }).click();
  await expect(recovery).toContainText('Облегчённые дни впереди');
  await expect(recovery.locator('.rows > li')).toContainText('восстановление');
  await recovery.getByRole('button', { name: 'Вернуть обычный режим' }).click();
  await expect(dialog.getByRole('radio', { name: /обычн/i })).toBeChecked();
  await dialog.getByRole('button', { name: 'Применить' }).click();
  await expect(recovery).not.toContainText('Облегчённые дни впереди');
});

test('personal notes are written, changed and removed', async ({ app }) => {
  await openLife(app, 'Заметки');
  const form = block(app, 'Новая заметка');
  await form.getByLabel('Заголовок').fill('Подарок маме');
  await form.getByLabel('Текст').fill('Шарф или книга');
  await form.getByRole('button', { name: 'Сохранить заметку' }).click();
  const list = block(app, 'Заметки');
  await expect(list.locator('.rows > li')).toContainText('Шарф или книга');
  await list.getByRole('button', { name: 'Открыть заметку: Подарок маме' }).click();
  const edit = block(app, 'Заметка');
  await edit.getByLabel('Текст').fill('Книга');
  await edit.getByRole('button', { name: 'Сохранить заметку' }).click();
  await expect(list.locator('.rows > li')).toHaveCount(1);
  await expect(list).toContainText('Книга');
  await saved(app);
  await app.reload();
  await pick(app, 'Заметки');
  await block(app, 'Заметки').getByRole('button', { name: 'Убрать: Подарок маме' }).click();
  await expect(block(app, 'Заметки')).toContainText('Заметок пока нет.');
});

test('the personal section fits every width from 320 to 3840 px', async ({ app }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the sizes are set by the test itself');
  await openLife(app);
  await newHabit(app, 'Очень длинное название привычки, чтобы проверить перенос строк на узком экране');
  for (const width of [320, 390, 768, 1440, 3840]) {
    await app.setViewportSize({ width, height: 900 });
    for (const tab of ['Привычки', 'Самочувствие', 'Сон и отдых', 'Нагрузка', 'Заметки']) {
      await pick(app, tab);
      await expectNoSidewaysScroll(app);
    }
    await app.getByRole('button', { name: 'Главная' }).click();
    await expectNoSidewaysScroll(app);
    await app.getByRole('button', { name: 'Личное' }).click();
  }
});
