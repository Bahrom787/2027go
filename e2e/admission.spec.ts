import type { Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, openCalendar, saved, test } from './support';

const pick = (page: Page, name: string) => page.locator('.segmented label').filter({ hasText: new RegExp(`^${name}$`) }).click();
const block = (page: Page, title: string) => page.locator('.study-block', { has: page.getByRole('heading', { name: title, exact: true }) });
async function openAdmission(page: Page) {
  await page.getByRole('button', { name: 'Пропустить настройку' }).click();
  await page.getByRole('button', { name: 'Учёба' }).click();
  await pick(page, 'Поступление');
}
const addFromCatalog = (page: Page, name: string) => block(page, 'Каталог университетов').getByRole('button', { name: `Добавить из каталога: ${name}` }).click();

test('catalogue: Zhejiang and Tsinghua come with programmes, requirements, deadlines and their official sources', async ({ app }) => {
  await openAdmission(app);
  const catalog = block(app, 'Каталог университетов');
  await expect(catalog).toContainText('Университетов пока нет');
  await expect(catalog).toContainText('прочитаны на официальных сайтах 25 декабря 2026 г. для поступления в 2027 году');
  await addFromCatalog(app, 'Zhejiang University');
  await expect(block(app, 'Zhejiang University')).toContainText('Ханчжоу, Китай');
  await expect(block(app, 'Zhejiang University').getByRole('link', { name: 'iczu.zju.edu.cn' })).toBeVisible();

  const programs = block(app, 'Специальности');
  const cs = programs.locator('.rows > li', { has: app.locator('strong', { hasText: /^Computer Science and Technology$/ }) });
  await expect(cs).toContainText('на китайском');
  await expect(cs).toContainText('24 800 юаней в год');
  await expect(cs.locator('.mark')).toHaveText('Подтверждено');
  await expect(cs).toContainText('поступление 2027');
  await expect(cs).toContainText('проверено 25 декабря 2026 г.');
  // What the catalogue prints unclearly is not presented as confirmed.
  await expect(programs.locator('.rows > li', { hasText: 'Software Engineering' }).locator('.mark')).toHaveText('Не подтверждено');

  const requirements = block(app, 'Требования к поступлению');
  for (const heading of ['Кто может подавать', 'Экзамены и отбор', 'Английский: IELTS, TOEFL', 'HSK', 'CSCA', 'SAT', 'Стоимость и сборы', 'Порядок поступления']) {
    await expect(requirements.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  }
  await expect(requirements).toContainText('Регистрационный сбор — 800 юаней');
  const deadlines = block(app, 'Сроки');
  await expect(deadlines).toContainText('28 февраля 2027 г. — Основной срок подачи заявления');
  await expect(deadlines).toContainText('осталось 55 дней');
  await expect(deadlines.getByRole('link', { name: 'csca.cn' }).first()).toBeVisible();
  await expect(block(app, 'Стипендии и гранты')).toContainText('Zhejiang Government Scholarship');
  await expect(block(app, 'Документы и шаги')).toContainText('Личное заявление, около 800 слов');

  await addFromCatalog(app, 'Tsinghua University');
  await expect(block(app, 'Tsinghua University')).toContainText('Пекин, Китай');
  await expect(block(app, 'Требования к поступлению')).toContainText('HSK 5 и выше, больше 60 баллов');
  await expect(block(app, 'Сроки')).toContainText('Второй раунд: конец приёма заявлений, 17:00 по Пекину');
  await expect(catalog.getByRole('button', { name: /Добавить из каталога/ })).toHaveCount(0);
  await expectNoSidewaysScroll(app);

  await saved(app);
  await app.reload();
  await pick(app, 'Поступление');
  await expect(app.getByLabel('Университет', { exact: true }).locator('option')).toHaveText(['Zhejiang University', 'Tsinghua University']);
  await expect(block(app, 'Специальности')).toContainText('Computer Science and Technology');
});

test('tracker: document states make the progress of each university; the home screen shows it with the nearest deadline', async ({ app }) => {
  await openAdmission(app);
  await addFromCatalog(app, 'Tsinghua University');
  const card = block(app, 'Tsinghua University');
  await expect(card).toContainText('Готово 0 из 13');
  const tracker = block(app, 'Документы и шаги');
  await tracker.getByLabel('Состояние: Аттестат о среднем образовании').selectOption({ label: 'Готово' });
  await tracker.getByLabel('Состояние: Создать учётную запись в Online Application System').selectOption({ label: 'Отправлено' });
  await tracker.getByLabel('Состояние: Школьные оценки на китайском или английском').selectOption({ label: 'Готовится' });
  await expect(card).toContainText('Готово 2 из 13');
  await expect(card).toContainText('Документы: 1 из 9. Шаги: 1 из 4.');
  await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '15');
  await expect(card).toContainText('О шансах на поступление она ничего не говорит');

  await card.getByLabel('Личные заметки').fill('Узнать про общежитие');
  await card.getByRole('button', { name: 'Сохранить заметки' }).click();
  await saved(app);
  await app.getByRole('button', { name: 'Главная' }).click();
  const tile = app.locator('.tile', { hasText: 'Поступление' });
  await expect(tile).toContainText('Tsinghua University: Второй раунд');
  await expect(tile).toContainText('осталось 55 дней');
  await expect(tile).toContainText('Tsinghua University: Готово 2 из 13');
  await expectNoSidewaysScroll(app);
  await tile.getByRole('button', { name: 'Открыть поступление' }).click();
  await expect(block(app, 'Tsinghua University').getByLabel('Личные заметки')).toHaveValue('Узнать про общежитие');
});

test('a fact stays confirmed only with a source, a check date and a year; editing it takes the confirmation away', async ({ app }) => {
  await openAdmission(app);
  await addFromCatalog(app, 'Tsinghua University');
  const requirements = block(app, 'Требования к поступлению');
  await requirements.getByRole('button', { name: 'Изменить требование: HSK' }).click();
  const dialog = app.getByRole('dialog');
  await expect(dialog.getByLabel('Статус')).toHaveValue('confirmed');
  await dialog.getByLabel('Требование').fill('HSK 6');
  await expect(dialog.getByLabel('Статус')).toHaveValue('unconfirmed');
  await expect(dialog).toContainText('статус сброшен на «Не подтверждено»');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  const hsk = requirements.locator('.rows > li', { hasText: 'HSK 6' });
  await expect(hsk.locator('.mark')).toHaveText('Не подтверждено');

  // A requirement of one's own: without a source it cannot be marked as confirmed.
  await requirements.getByRole('button', { name: 'Добавить требование' }).click();
  await dialog.getByLabel('Требование').fill('Нужна справка о прививках');
  await dialog.getByLabel('Статус').selectOption('confirmed');
  await dialog.getByLabel('Год поступления').fill('');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(dialog.getByRole('alert')).toContainText('укажите адрес источника, дату проверки и год поступления');
  await dialog.getByLabel('Адрес официального источника').fill('example.edu/health');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(dialog.getByRole('alert')).toContainText('веб-адресом');
  await dialog.getByLabel('Статус').selectOption('unconfirmed');
  await dialog.getByLabel('Адрес официального источника').fill('');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  const own = requirements.locator('.rows > li', { hasText: 'Нужна справка о прививках' });
  await expect(own.locator('.mark')).toHaveText('Не подтверждено');
  await expect(own).toContainText('источник не указан');

  // After reading the source the person confirms the fact themselves.
  await requirements.getByRole('button', { name: 'Изменить требование: Кто может подавать' }).last().click();
  await dialog.getByLabel('Адрес официального источника').fill('https://example.edu/health');
  await dialog.getByRole('button', { name: 'Проверено сегодня' }).click();
  await expect(dialog.getByLabel('Дата проверки')).toHaveValue('2027-01-04');
  await dialog.getByLabel('Год поступления').fill('2027');
  await dialog.getByLabel('Статус').selectOption('confirmed');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(own.locator('.mark')).toHaveText('Подтверждено');
  await expect(own.getByRole('link', { name: 'example.edu' })).toHaveAttribute('rel', 'noopener noreferrer');
});

test('a deadline becomes a task with a due date and does not touch the schedule', async ({ app }) => {
  await openAdmission(app);
  await addFromCatalog(app, 'Tsinghua University');
  const deadlines = block(app, 'Сроки');
  await deadlines.getByRole('button', { name: /Добавить в задачи: Второй раунд/ }).click();
  await expect(deadlines).toContainText('Есть в задачах');
  await expect(deadlines.getByRole('button', { name: /Добавить в задачи/ })).toHaveCount(0);
  await openCalendar(app, 'День');
  await expect(app.locator('.block.task')).toHaveCount(0);
  await app.getByRole('button', { name: 'Задачи' }).click();
  await pick(app, 'Входящие');
  const card = app.locator('.task-card', { hasText: 'Tsinghua University: Второй раунд' });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('28 февр.');

  // A deadline of one's own with no source is passed on as not confirmed.
  await app.getByRole('button', { name: 'Учёба' }).click();
  await block(app, 'Сроки').getByRole('button', { name: 'Добавить срок' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByLabel('Что нужно успеть').fill('Собеседование');
  await dialog.getByLabel('Дата', { exact: true }).fill('2027-03-20');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await block(app, 'Сроки').getByRole('button', { name: 'Добавить в задачи: Собеседование' }).click();
  await app.getByRole('button', { name: 'Задачи' }).click();
  await pick(app, 'Входящие');
  await expect(app.locator('.task-card', { hasText: 'Собеседование (не подтверждено)' })).toHaveCount(1);
});

test('a university of one\'s own: standard documents, a programme, a letter draft with a word count, deletion with everything', async ({ app }) => {
  await openAdmission(app);
  await block(app, 'Каталог университетов').getByRole('button', { name: 'Новый университет' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Заполните поле «Название»');
  await dialog.getByLabel('Название').fill('Технический университет');
  await dialog.getByLabel('Официальный сайт').fill('https://example.edu');
  await dialog.getByLabel('Страна').fill('Китай');
  await dialog.getByLabel('Город').fill('Шанхай');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  const card = block(app, 'Технический университет');
  await expect(card).toContainText('Шанхай, Китай');
  await expect(card).toContainText('Список документов и шагов пуст.');

  const tracker = block(app, 'Документы и шаги');
  await tracker.getByRole('button', { name: 'Добавить стандартный список документов' }).click();
  await expect(tracker.locator('.rows > li')).toHaveCount(8);
  for (const name of ['Паспорт', 'Аттестат', 'Переводы документов', 'Сертификаты', 'Мотивационное письмо', 'Рекомендательные письма', 'Портфолио', 'Заявление']) await expect(tracker.getByLabel(`Состояние: ${name}`)).toBeVisible();
  await expect(tracker.locator('.mark').first()).toHaveText('Не подтверждено');
  await expect(card).toContainText('Готово 0 из 8');

  await block(app, 'Специальности').getByRole('button', { name: 'Добавить специальность' }).click();
  await dialog.getByLabel('Специальность').fill('Robotics Engineering');
  await dialog.getByLabel('Направление').selectOption({ label: 'Robotics и автоматика' });
  await dialog.getByLabel('Срок обучения, лет').fill('4');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(block(app, 'Специальности')).toContainText('Robotics Engineering');
  await expect(block(app, 'Специальности')).toContainText('4 года');

  const letters = block(app, 'Мотивационные письма');
  await letters.getByRole('button', { name: 'Новый черновик' }).click();
  await dialog.getByLabel('Название').fill('Личное заявление');
  await dialog.getByLabel('Нужный объём, слов').fill('800');
  await dialog.getByLabel('Текст').fill('I want to study robotics because machines that help people fascinate me.');
  await expect(dialog).toContainText('слов: 12');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(letters).toContainText('слов: 12 из 800');
  await expectNoSidewaysScroll(app);

  await block(app, 'Каталог университетов').getByRole('button', { name: 'Удалить' }).click();
  await app.getByRole('button', { name: 'Да, удалить' }).click();
  await expect(block(app, 'Каталог университетов')).toContainText('Университетов пока нет');
  await saved(app);
  await app.reload();
  await pick(app, 'Поступление');
  await expect(block(app, 'Каталог университетов')).toContainText('Университетов пока нет');
});

test('programmes of both universities are compared side by side; an empty cell says the source does not state it', async ({ app }) => {
  await openAdmission(app);
  await addFromCatalog(app, 'Zhejiang University');
  await addFromCatalog(app, 'Tsinghua University');
  await pick(app, 'Сравнение');
  const picker = block(app, 'Что сравнить');
  await picker.getByLabel('Направление').selectOption({ label: 'Computer Science' });
  await expect(picker.locator('.rows > li')).toHaveCount(3);
  await picker.getByRole('checkbox', { name: /Computer Science and Technology.*Zhejiang University/ }).check();
  await picker.getByRole('checkbox', { name: /Computer Science and Technology.*Tsinghua University/ }).check();
  await expect(picker).toContainText('выбрано 2 из 4');
  const table = app.locator('table.compare');
  await expect(table.locator('thead th')).toHaveCount(3);
  const row = (name: string) => table.locator('tbody tr', { has: app.getByRole('rowheader', { name, exact: true }) });
  await expect(row('Университет')).toContainText('Zhejiang University');
  await expect(row('Университет')).toContainText('Tsinghua University');
  await expect(row('HSK').locator('td').nth(0)).toHaveText('HSK 5, 180 баллов');
  await expect(row('HSK').locator('td').nth(1)).toContainText('больше 60 баллов');
  await expect(row('Срок обучения').locator('td').nth(0)).toHaveText('4 года');
  await expect(row('Срок обучения').locator('td').nth(1)).toHaveText('не указано');
  await expect(row('Стоимость').locator('td').nth(1)).toContainText('30 000 юаней в год');
  await expect(row('Источник').locator('.mark')).toHaveText(['Подтверждено', 'Подтверждено']);
  await expect(app.getByText('Проходных баллов и шансов на поступление здесь нет')).toBeVisible();

  // No more than four at a time.
  await picker.getByLabel('Направление').selectOption({ label: 'Все направления' });
  const boxes = picker.getByRole('checkbox');
  await boxes.nth(1).check();
  await boxes.nth(3).check();
  await expect(picker).toContainText('выбрано 4 из 4');
  await expect(boxes.nth(4)).toBeDisabled();
  await expectNoSidewaysScroll(app);
});

test('the admission centre fits every width from 320 to 3840 px', async ({ app }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the sizes are set by the test itself');
  await openAdmission(app);
  await addFromCatalog(app, 'Zhejiang University');
  await addFromCatalog(app, 'Tsinghua University');
  for (const width of [320, 390, 768, 1024, 1440, 2560, 3840]) {
    await app.setViewportSize({ width, height: 900 });
    await pick(app, 'Университеты');
    await expectNoSidewaysScroll(app);
    await pick(app, 'Сравнение');
    const boxes = block(app, 'Что сравнить').getByRole('checkbox');
    if (!(await boxes.first().isChecked())) for (const i of [0, 3, 9, 11]) await boxes.nth(i).check();
    await expect(app.locator('table.compare thead th')).toHaveCount(5);
    await expectNoSidewaysScroll(app);
  }
});
