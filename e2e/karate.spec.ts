import type { Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, openCalendar, openView, saved, test } from './support';

const pick = (page: Page, name: string) => page.locator('.segmented label').filter({ hasText: new RegExp(`^${name}$`) }).click();
const block = (page: Page, title: string) => page.locator('.study-block', { has: page.getByRole('heading', { name: title, exact: true }) });
async function openKarate(page: Page, mode?: string) {
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
  await openView(page, 'Личное');
  await pick(page, 'Каратэ');
  if (mode) await pick(page, mode);
}

test('encyclopedia: sections of both styles, search, an article with its sources, a favourite and a personal note', async ({ app }) => {
  await openKarate(app);
  for (const title of ['История каратэ', 'Сётокан', 'Kyokushinkai', 'Мастера', 'Ката', 'Философия каратэ', 'Пояса и аттестация', 'Правила соревнований', 'Организации', 'Каратэ в Узбекистане', 'Библиотека']) await expect(block(app, title).first()).toBeVisible();
  const search = block(app, 'Поиск по энциклопедии');
  await expect(search).toContainText('Тексты взяты из вашего репозитория KARATE');
  await search.getByRole('searchbox').fill('хейан шодан');
  const results = block(app, 'Статьи');
  await expect(results.locator('.rows > li').first()).toContainText('Хэйан Сёдан');
  await results.getByRole('button', { name: 'Открыть статью: Хэйан Сёдан' }).click();

  const article = app.locator('article.article');
  await expect(article.getByRole('heading', { level: 2 })).toHaveText('Хэйан Сёдан');
  await expect(article).toContainText('平安初段');
  await expect(article).toContainText('Технику изучают на тренировке, под руководством тренера');
  await expect(article.locator('.callout').first()).toBeVisible();
  await expect(article.locator('.sources li').first()).toBeVisible();
  await expect(article.locator('.sources').getByRole('link', { name: 'jka.or.jp' }).first()).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(article.locator('.prose')).not.toContainText(/<Ref|<Callout|\*\*/);
  await article.getByRole('button', { name: 'В избранное: Хэйан Сёдан' }).click();
  await expect(article.getByRole('button', { name: 'Убрать из избранного: Хэйан Сёдан' })).toHaveAttribute('aria-pressed', 'true');
  await article.getByLabel('Мой конспект').fill('Счёт 21, сверить с тренером.');
  await article.getByRole('button', { name: 'Сохранить конспект' }).click();
  await expect(article.getByRole('status')).toHaveText('Сохранено');
  await expectNoSidewaysScroll(app);

  // A link inside the text leads to another article; the way back keeps the search.
  await article.locator('.prose button.link').first().click();
  await expect(app.locator('article.article').getByRole('heading', { level: 2 })).not.toHaveText('Хэйан Сёдан');
  await app.locator('article.article').getByRole('button', { name: 'К списку' }).click();
  await expect(search.getByRole('searchbox')).toHaveValue('хейан шодан');

  await search.getByRole('searchbox').fill('гэдан-барай');
  await search.getByRole('button', { name: 'Искать в тексте статей' }).click();
  await expect(results).toContainText('Найдено в тексте статей');
  await search.getByRole('searchbox').fill('');
  await search.getByLabel('Раздел').selectOption({ label: 'Ката' });
  await search.getByLabel('Стиль').selectOption({ label: 'Kyokushinkai' });
  await expect(results.locator('.rows > li').first()).toBeVisible();
  await expect(results).not.toContainText('Хэйан Сёдан');

  await saved(app);
  await app.reload();
  await pick(app, 'Каратэ');
  await pick(app, 'Избранное');
  await expect(block(app, 'Избранные статьи')).toContainText('Хэйан Сёдан');
  await expect(block(app, 'Мои конспекты')).toContainText('Счёт 21, сверить с тренером.');
});

test('glossary and timeline: terms with readings and sources, events marked as fact, disputed or legend', async ({ app }) => {
  await openKarate(app, 'Словарь');
  const terms = block(app, 'Словарь');
  await terms.getByRole('searchbox').fill('yoi');
  const row = terms.locator('.rows > li', { hasText: '用意' });
  await expect(row).toContainText('ёи · yōi · 用意');
  await row.locator('summary').click();
  await expect(row.locator('.sources li').first()).toBeVisible();
  await row.getByRole('button', { name: 'В избранное: ёи' }).click();
  await terms.getByRole('searchbox').fill('');
  await terms.getByLabel('Категория терминов').selectOption({ label: 'Команды' });
  await expect(terms.locator('.rows > li')).toHaveCount(12);

  await pick(app, 'Хронология');
  const timeline = block(app, 'Хронология');
  await timeline.getByLabel('Достоверность').selectOption({ label: 'Легенда' });
  await expect(timeline.locator('.rows > li')).toHaveCount(2);
  await expect(timeline.locator('.mark').first()).toHaveText('Легенда');
  await pick(app, 'Избранное');
  await expect(block(app, 'Избранные термины')).toContainText('yōi');
  await expectNoSidewaysScroll(app);
});

test('training diary, coach\'s advice, gradings and achievements are kept', async ({ app }) => {
  await openKarate(app, 'Дневник');
  const log = block(app, 'Дневник тренировок');
  await log.getByLabel('Над чем работали').fill('Хэйан Сёдан, стойки');
  await log.getByLabel('Силы после тренировки').selectOption({ label: 'Бодро' });
  await log.getByRole('button', { name: 'Записать тренировку' }).click();
  await expect(log.locator('.rows > li')).toContainText('1 ч 30 мин');
  await expect(log).toContainText('в этом месяце: 1, 1 ч 30 мин');

  const advice = block(app, 'Рекомендации тренера');
  await advice.getByRole('textbox', { name: 'Что посоветовал тренер' }).fill('Ниже стойка в дзэнкуцу-дати');
  await advice.getByRole('button', { name: 'Добавить' }).click();
  await advice.getByRole('checkbox', { name: 'Отработано: Ниже стойка в дзэнкуцу-дати' }).check();
  await expect(advice.locator('.rows > li')).toHaveClass(/resolved/);

  const gradings = block(app, 'Аттестации');
  await gradings.getByLabel('Степень').fill('7 кю');
  await gradings.getByLabel('Организация').fill('JKA');
  await gradings.getByLabel('Итог').selectOption({ label: 'Сдана' });
  await gradings.getByRole('button', { name: 'Добавить аттестацию' }).click();
  await expect(gradings.locator('.rows > li')).toContainText('7 кю — Сдана');
  await expect(gradings).toContainText('Требования к степеням у организаций разные');

  const awards = block(app, 'Спортивные достижения');
  await awards.getByLabel('Достижение').fill('2 место, ката');
  await awards.getByLabel('Соревнование').fill('Первенство города');
  await awards.getByRole('button', { name: 'Добавить достижение' }).click();
  await expect(block(app, 'Тренировки на неделе')).toContainText('нет событий категории «Спорт»');
  await expectNoSidewaysScroll(app);
  await saved(app);
  await app.reload();
  await pick(app, 'Каратэ');
  await pick(app, 'Дневник');
  await expect(block(app, 'Спортивные достижения')).toContainText('2 место, ката');
  await expect(block(app, 'Аттестации')).toContainText('JKA');
  await block(app, 'Дневник тренировок').getByRole('button', { name: /^Убрать/ }).click();
  await expect(block(app, 'Дневник тренировок')).toContainText('Тренировок пока не записано.');
});

test('sections and tabs can be hidden and brought back; a phone keeps the extra sections under "More"', async ({ app }, testInfo) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  const nav = app.locator('.nav');
  if (testInfo.project.name === 'phone') {
    await expect(nav.getByRole('button', { name: 'Настройки' })).toBeHidden();
    await expect(nav.getByRole('button', { name: 'Задачи' })).toBeVisible();
    await nav.getByRole('button', { name: 'Ещё' }).click();
    await expect(nav.getByRole('button', { name: 'Настройки' })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Учёба' })).toBeVisible();
    await nav.getByRole('button', { name: 'Закрыть' }).click();
    await expect(nav.getByRole('button', { name: 'Настройки' })).toBeHidden();
    await expectNoSidewaysScroll(app);
  } else {
    await expect(nav.getByRole('button', { name: 'Ещё' })).toBeHidden();
  }
  await openView(app, 'Настройки');
  const sections = app.locator('.panel', { has: app.getByRole('heading', { name: 'Разделы', exact: true }) });
  await sections.getByRole('group', { name: 'Основное меню' }).getByLabel('Задачи').uncheck();
  await sections.getByRole('group', { name: 'Личное' }).getByLabel('Сон и отдых').uncheck();
  await sections.getByRole('group', { name: 'Учёба' }).getByLabel('SAT').uncheck();
  await expect(nav.getByRole('button', { name: 'Задачи' })).toHaveCount(0);
  await saved(app);
  await app.goto('/#/tasks/2027-01-04/day');
  await app.reload();
  // A hidden section opened by its address shows the home screen instead.
  await expect(app.getByRole('heading', { level: 1 })).not.toHaveText('Задачи');
  await openView(app, 'Личное');
  await expect(app.locator('.segmented label', { hasText: 'Сон и отдых' })).toHaveCount(0);
  await expect(app.locator('.segmented label', { hasText: 'Привычки' })).toHaveCount(1);
  await openView(app, 'Учёба');
  await expect(app.locator('.segmented label', { hasText: /^SAT$/ })).toHaveCount(0);
  await openView(app, 'Настройки');
  await app.locator('.panel', { has: app.getByRole('heading', { name: 'Разделы', exact: true }) }).getByRole('group', { name: 'Основное меню' }).getByLabel('Задачи').check();
  await expect(nav.getByRole('button', { name: 'Задачи' })).toHaveCount(1);
});

test('a habit with a stated length takes its time out of the day, and the relaxing exercises count breaths silently', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await openCalendar(app, 'День');
  const before = await app.locator('.load p').first().innerText();
  await openView(app, 'Личное');
  await block(app, 'Сегодня').getByRole('button', { name: 'Новая привычка' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Что за привычка').fill('Чтение');
  await dialog.getByLabel('Сколько минут занимает').fill('700');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(dialog.getByRole('alert')).toContainText('от 1 до 600 минут');
  await dialog.getByLabel('Сколько минут занимает').fill('30');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(block(app, 'Сегодня').locator('.rows > li')).toContainText('30 мин');
  await pick(app, 'Нагрузка');
  await expect(block(app, 'Нагрузка на две недели')).toContainText('занимают 3 ч 30 мин в неделю');
  await openCalendar(app, 'День');
  const after = await app.locator('.load p').first().innerText();
  expect(after).not.toBe(before);

  await openView(app, 'Личное');
  await pick(app, 'Самочувствие');
  const relax = block(app, 'Короткие упражнения');
  await expect(relax).toContainText('Это не лечение');
  await relax.getByRole('button', { name: 'Начать счёт' }).click();
  await expect(relax.getByRole('status')).toHaveText('Вдох: 4');
  await app.clock.runFor(4000);
  await expect(relax.getByRole('status')).toContainText('Выдох');
  await relax.getByRole('button', { name: 'Остановить' }).click();
  await expect(relax.getByRole('status')).toHaveCount(0);
});

test('the karate section fits every width from 320 to 3840 px', async ({ app }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the sizes are set by the test itself');
  await openKarate(app);
  for (const width of [320, 390, 768, 1440, 3840]) {
    await app.setViewportSize({ width, height: 900 });
    for (const mode of ['Энциклопедия', 'Словарь', 'Хронология', 'Дневник', 'Избранное']) {
      await pick(app, mode);
      await expectNoSidewaysScroll(app);
    }
    await pick(app, 'Энциклопедия');
    await block(app, 'Пояса и аттестация').getByRole('button', { name: 'Введение: Пояса и аттестация' }).click();
    await expect(app.locator('article.article .prose')).toBeVisible();
    await expectNoSidewaysScroll(app);
    await app.locator('article.article').getByRole('button', { name: 'К списку' }).click();
  }
});
