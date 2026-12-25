import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { addGoal, expect, expectNoSidewaysScroll, mockGithub, openView, saved, test } from './support';

const pick = (page: Page, name: string | RegExp) => page.locator('.segmented label').filter({ hasText: name }).click();
const block = (page: Page, title: string) => page.locator('.study-block', { has: page.getByRole('heading', { name: title, exact: true }) });
const skip = (page: Page) => page.getByRole('button', { name: 'Пропустить настройку' }).click();
async function addProject(page: Page, name: string, repo = '') {
  await openView(page, 'Проекты');
  await page.getByRole('button', { name: 'Новый проект' }).click();
  const form = block(page, 'Новый проект');
  await form.getByLabel('Название').fill(name);
  if (repo) await form.getByLabel('Репозиторий GitHub').fill(repo);
  await form.getByRole('button', { name: 'Добавить проект' }).click();
}
const openProject = (page: Page, name: string) => page.getByRole('button', { name: `Открыть проект: ${name}` }).click();

const REPO = '/repos/octo-dev/site';
const repoBody = { full_name: 'octo-dev/site', description: 'My site', html_url: 'https://github.com/octo-dev/site', private: false, default_branch: 'main', stargazers_count: 3, forks_count: 1, open_issues_count: 2, pushed_at: '2027-01-03T10:00:00Z', language: 'TypeScript', topics: ['portfolio'], homepage: '', license: { spdx_id: 'MIT' }, archived: false };
const github: Record<string, unknown> = {
  '/user': { login: 'octo-dev' },
  '/users/octo-dev/repos': [repoBody, { ...repoBody, full_name: 'octo-dev/notes', html_url: 'https://github.com/octo-dev/notes', description: 'Notes app', language: 'Python' }],
  '/user/repos': [repoBody],
  [REPO]: repoBody,
  [`${REPO}/branches`]: [{ name: 'main', protected: true, commit: { sha: 'a'.repeat(40) } }, { name: 'footer', protected: false, commit: { sha: 'c'.repeat(40) } }],
  [`${REPO}/commits`]: [{ sha: 'b'.repeat(40), html_url: 'https://github.com/octo-dev/site/commit/bbb', commit: { message: 'Add header', author: { name: 'Octo', email: 'secret@example.org', date: '2027-01-03T09:00:00Z' } } }],
  [`${REPO}/pulls`]: [{ number: 7, title: 'Header', state: 'closed', merged_at: '2027-01-03T09:30:00Z', draft: false, user: { login: 'octo-dev' }, updated_at: '2027-01-03T09:30:00Z', html_url: 'https://github.com/octo-dev/site/pull/7', head: { ref: 'header' }, base: { ref: 'main' } }, { number: 8, title: 'Footer', state: 'open', merged_at: null, draft: true, user: { login: 'octo-dev' }, updated_at: '2027-01-04T04:30:00Z', html_url: 'https://github.com/octo-dev/site/pull/8', head: { ref: 'footer' }, base: { ref: 'main' } }],
  [`${REPO}/issues`]: [{ number: 5, title: 'Menu breaks on phones', user: { login: 'someone' }, created_at: '2027-01-02T00:00:00Z', comments: 2, labels: [{ name: 'bug' }], html_url: 'https://github.com/octo-dev/site/issues/5' }],
  [`${REPO}/actions/runs`]: { total_count: 2, workflow_runs: [{ id: 1, name: 'CI', display_title: 'Add header', status: 'completed', conclusion: 'success', head_branch: 'main', event: 'push', created_at: '2027-01-03T09:01:00Z', html_url: 'https://github.com/octo-dev/site/actions/runs/1' }, { id: 2, name: 'CI', display_title: 'Footer', status: 'completed', conclusion: 'failure', head_branch: 'footer', event: 'pull_request', created_at: '2027-01-04T04:31:00Z', html_url: 'https://github.com/octo-dev/site/actions/runs/2' }] },
  [`${REPO}/releases`]: [{ tag_name: 'v0.1.0', name: 'First version', published_at: '2027-01-03T12:00:00Z', prerelease: false, draft: false, html_url: 'https://github.com/octo-dev/site/releases/tag/v0.1.0' }],
};

test('a project: roadmap stages, a board of ordinary planner tasks, journal with time, links to a goal, the calendar and the home screen', async ({ app }) => {
  await skip(app);
  await addGoal(app, 'Портфолио');
  await openView(app, 'Проекты');
  await expect(app.locator('.empty')).toContainText('Проектов пока нет');
  await app.getByRole('button', { name: 'Новый проект' }).click();
  const form = block(app, 'Новый проект');
  await form.getByRole('button', { name: 'Добавить проект' }).click();
  await expect(form.getByRole('alert')).toContainText('Назовите проект');
  await form.getByLabel('Название').fill('Мой сайт');
  await form.getByLabel('О чём проект').fill('Личный сайт-портфолио');
  await form.getByLabel('Репозиторий GitHub').fill('not a repo');
  await form.getByRole('button', { name: 'Добавить проект' }).click();
  await expect(form.getByRole('alert')).toContainText('owner/name');
  await form.getByLabel('Репозиторий GitHub').fill('');
  await form.getByLabel('Связанная цель').selectOption({ label: 'Портфолио' });
  await form.getByRole('button', { name: 'Добавить проект' }).click();
  const card = app.locator('.goal', { has: app.getByRole('heading', { name: 'Мой сайт' }) });
  await expect(card).toContainText('Этапы не заданы — нет данных.');
  await openProject(app, 'Мой сайт');

  // Roadmap: two stages, one with a guide day; finishing one is half of the way.
  await pick(app, /^Этапы$/);
  const stages = block(app, 'Этапы разработки');
  for (const [title, version, due] of [['Каркас', '0.1.0', '2027-01-08'], ['Публикация', '1.0.0', '']] as const) {
    await stages.getByRole('button', { name: 'Новый этап' }).click();
    await stages.getByLabel('Что это за этап').fill(title);
    await stages.getByLabel('Версия').fill(version);
    if (due) await stages.getByLabel('К какому дню').fill(due);
    await stages.getByRole('button', { name: 'Добавить этап' }).click();
  }
  await expect(stages.locator('.milestones > li')).toHaveCount(2);
  await stages.getByLabel('Новый шаг этапа «Каркас»').fill('Шапка и подвал');
  await stages.getByLabel('Новый шаг этапа «Каркас»').press('Enter');
  await stages.getByRole('checkbox', { name: 'Шапка и подвал' }).check();
  // The section asks for no daily activity: no streaks, points, penalties or reminders about a quiet day.
  await expect(app.locator('.dev-view')).not.toContainText(/серия|подряд|штраф|балл|очк|каждый день|давно не|streak/i);
  await openView(app, 'Главная');
  await expect(app.locator('.tile', { has: app.getByRole('heading', { name: 'Дедлайны' }) })).toContainText('этап проекта «Мой сайт»');
  const tile = app.locator('.tile', { has: app.getByRole('heading', { name: 'Проекты', exact: true }) });
  await expect(tile).toContainText('Каркас');
  await app.goto('/#/calendar/2027-01-08/day');
  await expect(app.locator('.slot', { has: app.getByRole('heading', { name: 'Проекты и гранты' }) })).toContainText('Каркас');
  await openView(app, 'Главная');
  await tile.getByRole('button', { name: 'Мой сайт' }).click();
  await pick(app, /^Этапы$/);
  await stages.getByLabel('Состояние этапа «Каркас»').selectOption('done');
  await expect(stages.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
  await expect(stages).toContainText('готово 1 из 2');
  await expect(stages.locator('.milestones > li').first()).toContainText('достигнут 4 января');

  // Tasks: a task without a day waits in the inbox; with a day it is in the calendar like any other task.
  await pick(app, /^Задачи$/);
  await app.getByRole('button', { name: 'Новая задача проекта' }).click();
  const dialog = app.getByRole('dialog');
  await expect(dialog.getByLabel('Проект')).toHaveValue(/.+/);
  await dialog.getByLabel('Название').fill('Сверстать главную');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  const planned = app.locator('.board-column', { has: app.getByRole('heading', { name: /^Запланировано/ }) });
  await expect(planned.locator('li')).toContainText('без дня');
  await planned.getByRole('button', { name: /^Сверстать главную/ }).click();
  await dialog.getByLabel('Без дня (во входящие)').uncheck();
  await dialog.getByLabel('Дата', { exact: true }).fill('2027-01-06');
  await dialog.getByRole('button', { name: 'Сохранить' }).click();
  await expect(planned.locator('li')).toContainText('6 янв');
  await planned.getByLabel('Состояние задачи «Сверстать главную»').selectOption('in_progress');
  const doing = app.locator('.board-column', { has: app.getByRole('heading', { name: /^В процессе/ }) });
  await doing.getByLabel('Состояние задачи «Сверстать главную»').selectOption('done');
  await expect(app.locator('.board-column', { has: app.getByRole('heading', { name: /^Выполнено/ }) }).locator('li')).toHaveCount(1);
  await app.goto('/#/calendar/2027-01-06/day');
  await expect(app.getByText('Сверстать главную').first()).toBeVisible();
  await openView(app, 'Проекты');

  // Notes: a journal entry counts towards the time of the project; documentation and architecture are pages of their own.
  await pick(app, /^Заметки$/);
  const entry = block(app, 'Запись в журнал');
  await entry.getByLabel('Заголовок').fill('Вечер над сайтом');
  await entry.getByLabel('Текст').fill('Сделал шапку');
  await entry.getByLabel('Сколько минут работали').fill('45');
  await entry.getByRole('button', { name: 'Сохранить заметку' }).click();
  await expect(block(app, 'Журнал проекта').locator('.rows > li')).toContainText('45 мин');
  await pick(app, /^Архитектура$/);
  const note = block(app, 'Новая заметка об архитектуре');
  await note.getByLabel('Заголовок').fill('Хранение данных');
  await note.getByLabel('Текст').fill('Всё лежит в IndexedDB.');
  await note.getByRole('button', { name: 'Сохранить заметку' }).click();
  await expect(block(app, 'Заметки об архитектуре').locator('.rows > li')).toContainText('Хранение данных');
  await pick(app, /^Документация$/);
  await expect(block(app, 'Документация').locator('.rows > li')).toHaveCount(0);

  // Overview: only what the records show.
  await pick(app, /^Обзор$/);
  const overview = block(app, 'Обзор');
  await expect(overview).toContainText('готово 1 из 2');
  await expect(overview).toContainText('выполнено 1 из 1');
  await expect(overview).toContainText('всего 1 ч 15 мин');
  await expect(overview).toContainText('не требует ежедневной активности');
  await expectNoSidewaysScroll(app);

  // The goal shows its project, and the week review counts the work.
  await openView(app, 'Цели');
  await expect(app.locator('.goal', { has: app.getByRole('heading', { name: 'Портфолио' }) })).toContainText('Проекты: Мой сайт');
  await pick(app, /^Обзоры$/);
  await expect(block(app, 'Проекты')).toContainText('готов этап «Каркас»');

  // Removing the project keeps its tasks in the planner.
  await openView(app, 'Проекты');
  await overview.getByRole('button', { name: 'Удалить проект' }).click();
  await expect(overview.locator('.confirm')).toContainText('1 задача останется в планировщике без проекта');
  await overview.getByRole('button', { name: 'Да, удалить проект' }).click();
  await expect(app.locator('.empty')).toContainText('Проектов пока нет');
  await app.goto('/#/calendar/2027-01-06/day');
  await expect(app.getByText('Сверстать главную').first()).toBeVisible();
  await saved(app);
});

test('GitHub is off until switched on, asks only when a button is pressed, only reads, and its token never goes into a backup', async ({ app }, testInfo) => {
  const calls = await mockGithub(app, github);
  await skip(app);
  await addProject(app, 'Сайт', 'octo-dev/site');
  // Off by default: the panel says so and nothing is requested.
  await expect(block(app, 'Репозитории на GitHub')).toContainText('GitHub выключен');
  await openProject(app, 'Сайт');
  await pick(app, /^GitHub$/);
  await expect(block(app, 'GitHub')).toContainText('GitHub выключен');
  expect(calls).toEqual([]);

  // Switching on needs a user name; the token is tried once and kept on the device only.
  await block(app, 'GitHub').getByRole('button', { name: 'Открыть настройки' }).click();
  const panel = app.locator('.panel', { has: app.getByRole('heading', { name: 'Интеграции' }) });
  await expect(panel).toContainText('выключены, пока вы сами их не включите');
  await panel.getByLabel('Включить GitHub').click();
  await expect(panel.getByRole('alert')).toContainText('Укажите имя пользователя GitHub');
  await expect(panel.getByLabel('Включить GitHub')).not.toBeChecked();
  await panel.getByLabel('Имя пользователя GitHub').fill('octo-dev');
  await panel.getByLabel('Включить GitHub').check();
  await expect(panel.getByRole('status')).toContainText('GitHub включён');
  expect(calls).toEqual([]);
  const token = 'T'.repeat(40);
  await panel.getByLabel('Токен доступа').fill('short');
  await panel.getByRole('button', { name: 'Проверить и сохранить токен' }).click();
  await expect(panel.getByRole('alert')).toContainText('не похоже на токен');
  await panel.getByLabel('Токен доступа').fill(token);
  await panel.getByRole('button', { name: 'Проверить и сохранить токен' }).click();
  await expect(panel.getByRole('status')).toContainText('Он принадлежит пользователю octo-dev');
  await expect(panel.getByLabel('Токен доступа')).toHaveValue('');
  await expect(panel).toContainText('без шифрования и не попадает в файл резервной копии');
  expect(calls.map((c) => c.path)).toEqual(['/user']);

  // Repositories: loaded by a button, added as projects with one press.
  await openView(app, 'Проекты');
  await app.getByRole('button', { name: 'К списку проектов' }).click();
  const repos = block(app, 'Репозитории на GitHub');
  await repos.getByRole('button', { name: 'Загрузить список репозиториев' }).click();
  await expect(repos.locator('.rows > li')).toHaveCount(1);
  await expect(repos.locator('.rows > li')).toContainText('уже в проектах');

  // The repository of a project: Actions, pull requests, issues, commits, releases, branches.
  await openProject(app, 'Сайт');
  await pick(app, /^GitHub$/);
  const gh = block(app, 'GitHub');
  await expect(gh).toContainText('Запрос отправляется только по нажатию кнопки');
  await gh.getByRole('button', { name: 'Загрузить с GitHub' }).click();
  await expect(gh.locator('.facts')).toContainText('octo-dev/site');
  await expect(gh).toContainText('Осталось запросов в этом часу');
  await expect(gh).toContainText('Только чтение');
  const runs = block(app, 'GitHub Actions');
  await expect(runs.locator('.rows > li').first()).toContainText('успешно');
  await expect(runs.locator('.rows > li').nth(1)).toContainText('ошибка');
  await expect(block(app, 'Pull Requests').locator('.rows > li').first()).toContainText('#7 Header');
  await expect(block(app, 'Pull Requests').locator('.rows > li').first()).toContainText('слит');
  await expect(block(app, 'Pull Requests').locator('.rows > li').nth(1)).toContainText('черновик');
  await expect(block(app, 'Issues').locator('.rows > li')).toContainText('Menu breaks on phones');
  await expect(block(app, 'Коммиты').locator('.rows > li')).toContainText('Add header');
  await expect(block(app, 'Релизы').locator('.rows > li')).toContainText('First version');
  await expect(block(app, 'Ветки').locator('.facts li').first()).toContainText('основная');
  const link = block(app, 'Pull Requests').getByRole('link', { name: '#7 Header' });
  await expect(link).toHaveAttribute('href', 'https://github.com/octo-dev/site/pull/7');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  // The e-mail address GitHub sends with a commit is never shown.
  await expect(app.locator('.dev-view')).not.toContainText('secret@example.org');
  await expectNoSidewaysScroll(app);

  // Every request was a plain read carrying the token as a header; nothing was sent in a body.
  expect(calls.length).toBe(1 + 1 + 7);
  expect(calls.every((c) => c.method === 'GET' && c.body === null && c.authorization === `Bearer ${token}`)).toBe(true);

  // The answers stay on the device: after a reload they are shown without a new request.
  await saved(app);
  await app.reload();
  await openView(app, 'Проекты');
  await openProject(app, 'Сайт');
  await pick(app, /^GitHub$/);
  await expect(block(app, 'GitHub Actions').locator('.rows > li')).toHaveCount(2);
  expect(calls.length).toBe(9);

  // The portfolio reads the same answers.
  await app.getByRole('button', { name: 'К списку проектов' }).click();
  await pick(app, /^Портфолио$/);
  await block(app, 'Какие проекты показывать в портфолио').getByLabel('Сайт').check();
  const item = block(app, 'Сайт');
  await item.getByLabel('Сайт: Есть понятный README').check();
  await item.getByLabel('Коротко о проекте для портфолио').fill('Личный сайт');
  await expect(item).toContainText('готово 1 из 7');
  await expect(item).toContainText('По данным GitHub');
  await expect(item.locator('.facts')).toContainText('MIT');
  await expect(item.locator('.facts')).toContainText('portfolio');

  // A backup carries the projects and the switch, never the token or the answers of GitHub.
  await openView(app, 'Настройки');
  const download = app.waitForEvent('download');
  await app.getByRole('button', { name: 'Сохранить копию в файл' }).click();
  const file = testInfo.outputPath('backup.json');
  await (await download).saveAs(file);
  const text = readFileSync(file, 'utf8');
  expect(text).not.toContain(token);
  expect(text).not.toContain('Add header');
  const backup = JSON.parse(text) as { data: { dev: { projects: { name: string; repo: string; portfolio: { show: boolean } }[]; github: { enabled: boolean; user: string } } } };
  expect(backup.data.dev.github).toEqual({ enabled: true, user: 'octo-dev' });
  expect(backup.data.dev.projects[0]).toMatchObject({ name: 'Сайт', repo: 'octo-dev/site', portfolio: { show: true } });

  // Forgetting GitHub removes the token and the answers; switching off stops requests.
  await panel.getByRole('button', { name: 'Забыть всё о GitHub на этом устройстве' }).click();
  await expect(panel.getByRole('status')).toContainText('удалены с этого устройства');
  await panel.getByLabel('Включить GitHub').uncheck();
  await openView(app, 'Проекты');
  await pick(app, /^Проекты$/);
  await openProject(app, 'Сайт');
  await pick(app, /^GitHub$/);
  await expect(block(app, 'GitHub')).toContainText('GitHub выключен');
  await expect(block(app, 'GitHub Actions')).toHaveCount(0);
  expect(calls.length).toBe(9);
});

test('GitHub without a token reads public repositories, adds one as a project and explains errors plainly', async ({ app }) => {
  const calls = await mockGithub(app, { ...github, '/repos/octo-dev/notes': { status: 403, body: { message: 'API rate limit exceeded' }, remaining: 0 } });
  await skip(app);
  await openView(app, 'Настройки');
  const panel = app.locator('.panel', { has: app.getByRole('heading', { name: 'Интеграции' }) });
  await panel.getByLabel('Имя пользователя GitHub').fill('octo-dev');
  await panel.getByLabel('Включить GitHub').check();
  await openView(app, 'Проекты');
  const repos = block(app, 'Репозитории на GitHub');
  await repos.getByRole('button', { name: 'Загрузить список репозиториев' }).click();
  await expect(repos.locator('.rows > li')).toHaveCount(2);
  await repos.getByRole('button', { name: 'Добавить как проект: octo-dev/notes' }).click();
  const form = block(app, 'Новый проект');
  await expect(form.getByLabel('Название')).toHaveValue('notes');
  await expect(form.getByLabel('Репозиторий GitHub')).toHaveValue('octo-dev/notes');
  await form.getByRole('button', { name: 'Добавить проект' }).click();
  await expect(repos.locator('.rows > li').filter({ hasText: 'octo-dev/notes' })).toContainText('уже в проектах');
  await openProject(app, 'notes');
  await pick(app, /^GitHub$/);
  await block(app, 'GitHub').getByRole('button', { name: 'Загрузить с GitHub' }).click();
  await expect(block(app, 'GitHub').getByRole('alert')).toContainText('Лимит запросов GitHub на этот час исчерпан');
  expect(calls.every((c) => c.method === 'GET' && c.authorization === undefined)).toBe(true);
  expect(calls[0]!.path).toBe('/users/octo-dev/repos');
});

test('the learning map: areas, starter topics, own topics, a level set by the person, and a session that respects the day limit', async ({ app }) => {
  await skip(app);
  await openView(app, 'Проекты');
  await pick(app, /^Навыки$/);
  const map = block(app, 'Карта навыков');
  await expect(map.locator('.skill-areas > li')).toHaveCount(10);
  await expect(map).toContainText('нет баллов, сроков и обязательной ежедневной практики');
  await map.getByRole('button', { name: /^Git/ }).click();
  const form = block(app, 'Новая тема: Git');
  await form.getByRole('button', { name: /Добавить стартовые темы/ }).click();
  const list = block(app, 'Git');
  await expect(list.locator('.rows > li')).toHaveCount(5);
  await expect(form.getByRole('button', { name: /Добавить стартов/ })).toHaveCount(0);
  await list.getByLabel('Уровень темы «Pull requests and review»').selectOption('confident');
  await form.getByLabel('Тема').fill('Git bisect');
  await form.getByLabel('Где учить').fill('https://example.org/bisect');
  await form.getByRole('button', { name: 'Сохранить тему' }).click();
  await expect(list.locator('.rows > li')).toHaveCount(6);
  await expect(list.getByRole('link', { name: 'https://example.org/bisect' })).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(map.getByRole('button', { name: /^Git/ })).toContainText('уверенно 1, изучаю 0, всего 6');

  await list.getByRole('button', { name: 'Запланировать занятие: Git bisect' }).click();
  await list.getByLabel('День').fill('2027-01-07');
  await list.getByLabel('Минут').fill('40');
  await list.getByRole('button', { name: 'Добавить в расписание' }).click();
  await expect(list.getByRole('status')).toContainText('Добавлено в расписание на 7 января');
  for (let i = 0; i < 12; i++) {
    await list.getByRole('button', { name: 'Запланировать занятие: Git bisect' }).click();
    await list.getByLabel('День').fill('2027-01-07');
    await list.getByLabel('Минут').fill('180');
    await list.getByRole('button', { name: 'Добавить в расписание' }).click();
    if (await list.getByRole('alert').isVisible()) break;
  }
  await expect(list.getByRole('alert')).toContainText('не хватает свободного времени');
  await list.getByRole('button', { name: 'Отмена' }).click();
  await list.getByRole('button', { name: 'Убрать: Rebase and history' }).click();
  await expect(list.locator('.rows > li')).toHaveCount(5);
  await expectNoSidewaysScroll(app);
  await app.goto('/#/calendar/2027-01-07/day');
  await expect(app.getByText('Навык: Git bisect').first()).toBeVisible();
});

test('grants: every fact is entered by the person, an unchecked date is marked, documents are a checklist, the date shows in the calendar', async ({ app }) => {
  await skip(app);
  await openView(app, 'Проекты');
  await pick(app, /^Гранты$/);
  const form = block(app, 'Новый грант или программа');
  await expect(form).toContainText('Приложение не знает ни одного гранта');
  await expect(block(app, 'Гранты и программы')).toContainText('Список пуст');
  await form.getByLabel('Название').fill('Грант для школьников');
  await form.getByLabel('Кто проводит').fill('Фонд');
  await form.getByLabel('Срок подачи').fill('2027-01-09');
  await form.getByLabel('Срок проверен на официальной странице').check();
  await form.getByRole('button', { name: 'Сохранить' }).click();
  await expect(form.getByRole('alert')).toContainText('укажите сам срок и официальную страницу');
  await form.getByLabel('Официальная страница').fill('example.org');
  await form.getByRole('button', { name: 'Сохранить' }).click();
  await expect(form.getByRole('alert')).toContainText('начинаться с https');
  await form.getByLabel('Срок проверен на официальной странице').uncheck();
  await form.getByLabel('Официальная страница').fill('');
  await form.getByRole('button', { name: 'Сохранить' }).click();
  const list = block(app, 'Гранты и программы');
  await expect(list.locator('.rows > li')).toContainText('не подтверждено');

  // An unchecked date is shown as such everywhere.
  await openView(app, 'Главная');
  await expect(app.locator('.tile', { has: app.getByRole('heading', { name: 'Дедлайны' }) })).toContainText('срок подачи на грант, не подтверждён');
  await app.goto('/#/calendar/2027-01-09/day');
  await expect(app.locator('.slot', { has: app.getByRole('heading', { name: 'Проекты и гранты' }) })).toContainText('не подтверждён');
  await openView(app, 'Проекты');

  // Checking the date needs the official page; the day of the check is kept.
  await list.getByRole('button', { name: 'Изменить: Грант для школьников' }).click();
  const editor = block(app, 'Грант или программа');
  await editor.getByLabel('Официальная страница').fill('https://example.org/grant');
  await editor.getByLabel('Срок проверен на официальной странице').check();
  await editor.getByLabel('Состояние').selectOption('preparing');
  await editor.getByRole('button', { name: 'Сохранить' }).click();
  await expect(list.locator('.rows > li')).toContainText('проверено 4 января');
  await expect(list.locator('.rows > li')).toContainText('готовлю документы');
  await list.getByLabel('Новый документ для «Грант для школьников»').fill('Мотивационное письмо');
  await list.getByRole('button', { name: 'Добавить документ' }).click();
  await list.getByRole('checkbox', { name: 'Мотивационное письмо' }).check();
  await expect(list.locator('.checklist label.done')).toHaveText('Мотивационное письмо');
  await list.getByRole('button', { name: 'Запланировать занятие: Грант для школьников' }).click();
  await list.getByRole('button', { name: 'Добавить в расписание' }).click();
  await expect(list.getByRole('status')).toContainText('Добавлено в расписание');
  await expectNoSidewaysScroll(app);
  await list.getByRole('button', { name: 'Убрать: Грант для школьников' }).click();
  await expect(list).toContainText('Список пуст');
});

test('an indicator value can be entered for a past day, corrected and removed', async ({ app }) => {
  await skip(app);
  await addGoal(app, 'IELTS');
  const goal = app.locator('.goal');
  await goal.getByRole('button', { name: /Этапы, показатели, история/ }).click();
  await goal.getByRole('button', { name: 'Новый показатель' }).click();
  await goal.getByLabel('Что измеряем').fill('Балл');
  await goal.getByLabel('Сейчас', { exact: true }).fill('5');
  await goal.getByLabel('Цель', { exact: true }).fill('7');
  await goal.getByRole('button', { name: 'Добавить показатель' }).click();
  const metric = goal.locator('.metrics > li');
  await app.clock.fastForward(6 * 24 * 3600 * 1000);
  await metric.getByLabel('Новое значение показателя «Балл»').fill('6');
  await metric.getByRole('button', { name: 'Записать' }).click();
  // A value for a day that has passed.
  await metric.getByLabel('Новое значение показателя «Балл»').fill('5.5');
  await metric.getByLabel('День значения показателя «Балл»').fill('2027-01-06');
  await metric.getByRole('button', { name: 'Записать' }).click();
  await expect(metric.getByRole('img', { name: 'График показателя «Балл», записей: 2' })).toBeVisible();
  // A day that has not come is refused.
  await metric.getByLabel('Новое значение показателя «Балл»').fill('7');
  await metric.getByLabel('День значения показателя «Балл»').fill('2027-03-01');
  await metric.getByRole('button', { name: 'Записать' }).click();
  await expect(metric.getByRole('alert')).toContainText('сегодняшний или прошедший день');
  await metric.getByRole('button', { name: 'Записи показателя «Балл»' }).click();
  const entries = metric.locator('.metric-entries li');
  await expect(entries).toHaveCount(2);
  await expect(entries.nth(1)).toContainText('6 января');
  // Correcting the past value replaces it; removing takes it away.
  await metric.getByRole('button', { name: 'Исправить значение показателя «Балл» за 6 января' }).click();
  await expect(metric.getByLabel('Новое значение показателя «Балл»')).toHaveValue('5.5');
  await metric.getByLabel('Новое значение показателя «Балл»').fill('5.8');
  await metric.getByRole('button', { name: 'Записать' }).click();
  await expect(entries.nth(1)).toContainText('5,8');
  await expect(entries).toHaveCount(2);
  await metric.getByRole('button', { name: 'Убрать значение показателя «Балл» за 6 января' }).click();
  await expect(entries).toHaveCount(1);
  await expect(metric).toContainText('Сейчас 6');
});

test('the app mentions a backup after a few days of use, shows when the last one was saved, and stops once one is saved', async ({ app }) => {
  await skip(app);
  await addGoal(app, 'Английский');
  await openView(app, 'Главная');
  await expect(app.getByText('ещё не сохранялась')).toHaveCount(0);
  await app.clock.fastForward(4 * 24 * 3600 * 1000);
  await openView(app, 'Задачи');
  await openView(app, 'Главная');
  const notice = app.locator('.tile.attention');
  await expect(notice).toContainText('Копия данных на этом устройстве ещё не сохранялась');
  await notice.getByRole('button', { name: 'Сохранить копию' }).click();
  const panel = app.locator('.panel', { has: app.getByRole('heading', { name: 'Данные и приватность', exact: true }) });
  await expect(panel).toContainText('ещё не сохранялась на этом устройстве');
  await expect(panel).toContainText('Данные хранятся только в этом браузере');
  await expect(panel).toContainText('Не входят файлы, прикреплённые к задачам, и токен GitHub');
  const download = app.waitForEvent('download');
  await panel.getByRole('button', { name: 'Сохранить копию в файл' }).click();
  await download;
  await expect(panel).toContainText('0 дней назад');
  await openView(app, 'Главная');
  await expect(app.getByText('Копия данных')).toHaveCount(0);
  await app.clock.fastForward(8 * 24 * 3600 * 1000);
  await openView(app, 'Задачи');
  await openView(app, 'Главная');
  await expect(notice).toContainText('Копия данных сохранялась 8 дней назад');
});

test('the developer centre fits every width from 320 to 3840 px and can be hidden', async ({ app }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'widths are set by hand');
  await skip(app);
  await addProject(app, 'Очень длинное название проекта для проверки переноса строк на узком экране');
  await app.getByRole('button', { name: /^Открыть проект/ }).click();
  for (const width of [320, 390, 768, 1440, 3840]) {
    await app.setViewportSize({ width, height: 900 });
    for (const page of ['Обзор', 'Этапы', 'Задачи', 'Заметки', 'GitHub']) {
      await pick(app, new RegExp(`^${page}$`));
      await expectNoSidewaysScroll(app);
    }
    for (const tab of ['Навыки', 'Гранты', 'Портфолио', 'Проекты']) {
      await pick(app, new RegExp(`^${tab}$`));
      await expectNoSidewaysScroll(app);
    }
  }
  await openView(app, 'Настройки');
  await expectNoSidewaysScroll(app);
  await app.locator('.panel', { has: app.getByRole('heading', { name: 'Разделы', exact: true }) }).getByLabel('Проекты', { exact: true }).first().uncheck();
  await expect(app.locator('.nav').getByRole('button', { name: 'Проекты', exact: true })).toHaveCount(0);
  await openView(app, 'Главная');
  await expect(app.getByRole('heading', { name: 'Проекты', exact: true })).toHaveCount(0);
});

test('several projects are added at once from a list of names; names already there are not doubled', async ({ app }) => {
  await app.getByRole('button', { name: 'Пропустить настройку' }).click();
  await openView(app, 'Проекты');
  await app.getByRole('button', { name: 'Несколько проектов сразу' }).click();
  const form = block(app, 'Несколько проектов сразу');
  await form.getByRole('button', { name: 'Добавить проекты' }).click();
  await expect(form.getByRole('alert')).toHaveText('Впишите хотя бы одно название.');
  await form.getByLabel('Названия проектов').fill('Сайт школы\n\n  Бот для заметок  \nсайт школы\nПортфолио');
  await form.getByRole('button', { name: 'Добавить проекты' }).click();
  await expect(app.getByRole('status')).toHaveText('Добавлено проектов: 3. Уже были в списке: 1.');
  await expect(app.locator('.goals > li h2')).toHaveText(['Бот для заметок', 'Портфолио', 'Сайт школы']);
  await expect(app.locator('.goals > li').first()).toContainText('Идея');

  // A second pass with the same names adds nothing.
  await app.getByRole('button', { name: 'Несколько проектов сразу' }).click();
  await form.getByLabel('Названия проектов').fill('Портфолио');
  await form.getByRole('button', { name: 'Добавить проекты' }).click();
  await expect(app.getByRole('status')).toHaveText('Добавлено проектов: 0. Уже были в списке: 1.');
  await expect(app.locator('.goals > li')).toHaveCount(3);
});

test('portfolio: projects chosen for showing, a short pitch and a checklist of what is ready, kept after a restart', async ({ app }) => {
  await skip(app);
  await addProject(app, 'Мой сайт');
  await addProject(app, 'Черновик');
  await pick(app, /^Портфолио$/);
  const choose = block(app, 'Какие проекты показывать в портфолио');
  await expect(app.locator('.study-grid .study-block')).toHaveCount(0);
  await choose.getByRole('checkbox', { name: 'Мой сайт' }).check();
  const card = block(app, 'Мой сайт');
  await expect(card).toContainText('готово 0 из 7');
  await card.getByLabel('Коротко о проекте для портфолио').fill('Сайт школы: расписание и новости.');
  await card.getByRole('checkbox', { name: 'Мой сайт: Есть понятный README' }).check();
  await card.getByRole('checkbox', { name: 'Мой сайт: Указана лицензия' }).check();
  await expect(card).toContainText('готово 2 из 7');
  // A project without a repository says so instead of showing empty facts.
  await expect(card).not.toContainText('По данным GitHub');
  // The checklist counts what is ready and nothing else: no score and no rank.
  await expect(app.locator('.dev-view')).not.toContainText(/рейтинг|балл|уровень|место в/i);
  await expect(block(app, 'Черновик')).toHaveCount(0);

  await saved(app);
  await app.reload();
  await openView(app, 'Проекты');
  await pick(app, /^Портфолио$/);
  await expect(card).toContainText('готово 2 из 7');
  await expect(card.getByLabel('Коротко о проекте для портфолио')).toHaveValue('Сайт школы: расписание и новости.');
  await card.getByRole('button', { name: 'Открыть проект: Мой сайт' }).click();
  await expect(app.getByRole('heading', { name: 'Мой сайт', exact: true })).toBeVisible();
});
