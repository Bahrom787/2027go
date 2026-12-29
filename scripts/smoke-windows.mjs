/**
 * Goes the owner's way on a real Windows computer (in CI): the archive of the branch, unpacked into a folder with a
 * space and Russian letters, and double-click files started as Explorer starts them. Nothing here uses Cloudflare.
 *
 *   node scripts/smoke-windows.mjs <unpacked folder>                     the archive of the source
 *   node scripts/smoke-windows.mjs <unpacked folder> <package folder>    the ready package, unpacked from the second folder
 *
 * It stops at the first thing that does not work as docs/WINDOWS_TEST.md promises.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';

const APP = resolve(process.argv[2]);
/** The folder the ready package was unpacked from; undefined for the archive of the source. */
const PACKAGE = process.argv[3] && resolve(process.argv[3]);
const URL_ = 'http://localhost:2027';
const DATA = join(process.env.LOCALAPPDATA, '2027go');
const STARTUP = join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', '2027go.vbs');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const step = (text) => console.log(`\n=== ${text}`);

const version = () => fetch(`${URL_}/api/local/version`, { signal: AbortSignal.timeout(2000) }).then((r) => r.json(), () => null);
async function until(what, check, limit) {
  const end = Date.now() + limit;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await wait(500);
  }
  throw new Error(`Не дождались: ${what}`);
}

/** Starts a .cmd file the way a double click does. The text of the window is collected. */
function doubleClick(file, env = process.env) {
  const child = spawn('cmd.exe', ['/d', '/s', '/c', `""${join(APP, file)}""`], { cwd: 'C:\\', env, stdio: ['ignore', 'pipe', 'pipe'], windowsVerbatimArguments: true });
  const window_ = { text: '', code: null, child };
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      window_.text += chunk;
      process.stdout.write(chunk);
    });
  }
  window_.closed = new Promise((done) => child.on('exit', (code) => done((window_.code = code))));
  return window_;
}
async function stop() {
  const { controlToken } = JSON.parse(readFileSync(join(DATA, 'config.json'), 'utf8'));
  const answer = await fetch(`${URL_}/api/local/stop`, { method: 'POST', headers: { 'x-local-control': controlToken } });
  assert.equal(answer.status, 200);
  await until('сервер остановился', async () => (await version()) === null, 15_000);
}

if (PACKAGE) {
  step('Готовый пакет распакован не целиком: понятное сообщение, а не просьба поставить Node.js');
  renameSync(join(APP, 'node'), join(APP, 'node-away'));
  const broken = doubleClick('2027go-windows.cmd');
  assert.equal(await broken.closed, 1);
  assert.match(broken.text, /не хватает файлов приложения/);
  assert.doesNotMatch(broken.text, /Не найден Node/);
  renameSync(join(APP, 'node-away'), join(APP, 'node'));
}

step(PACKAGE ? 'Первый запуск готового пакета: свой Node.js, ничего не ставится и не собирается' : 'Первый запуск: установка частей, сборка, сервер. Node.js есть, но PATH его ещё не знает');
assert.ok(!existsSync(join(APP, 'node_modules')), 'папка должна быть как из архива');
const system = process.env.SystemRoot;
const bare = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PATH'));
bare.Path = `${system}\\System32;${system};${system}\\System32\\WindowsPowerShell\\v1.0`;
const first = doubleClick('2027go-windows.cmd', bare);
const started = await until('первый запуск', async () => (first.code !== null ? assert.fail(`окно закрылось с кодом ${first.code}`) : version()), 8 * 60_000);
assert.equal(started.service, '2027go-local');
await until('подсказки в окне', () => first.text.includes('Код установки синхронизации'), 20_000);
if (PACKAGE) assert.doesNotMatch(first.text, /устанавливаю|Собираю/, 'готовый пакет ничего не ставит и не собирает');
if (PACKAGE) assert.match(first.text, new RegExp(`Версия: .*сборка ${JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')).build}`));
assert.match(first.text, /Приложение на этом компьютере:\s+http:\/\/localhost:2027\//, 'русский текст в окне читается');

step('Страница, заголовки безопасности, папка данных');
const page = await fetch(`${URL_}/`);
assert.equal(page.status, 200);
assert.match(await page.text(), /<title>2027/);
assert.match(page.headers.get('content-security-policy') ?? '', /default-src 'self'/);
assert.equal((await (await fetch(`${URL_}/api/sync/health`)).json()).ready, true);
assert.ok(existsSync(join(DATA, 'config.json')) && existsSync(join(DATA, 'sync.sqlite')));
await until('копия базы за сегодня', () => existsSync(join(DATA, 'backups')) && readdirSync(join(DATA, 'backups')).length === 1, 10_000);

step('Из домашней сети сервер не виден');
const outside = Object.values(networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
assert.ok(outside.length > 0);
for (const address of outside) {
  const open = await new Promise((done) => {
    const socket = connect({ host: address, port: 2027, timeout: 3000 });
    socket.on('connect', () => done(true)).on('error', () => done(false)).on('timeout', () => done(false));
  });
  assert.equal(open, false, `порт открыт на ${address}`);
}

step('Второй двойной щелчок: сервер тот же');
const second = doubleClick('2027go-windows.cmd');
assert.equal(await second.closed, 0);
assert.match(second.text, /2027go уже работает/);
assert.doesNotMatch(second.text, /устанавливаю|Собираю/, 'повторный запуск ничего не ставит и не собирает');

if (PACKAGE) {
  step('Обновление: stop.cmd, новый архив в ту же папку, запуск');
  const halt = doubleClick('launch\\windows\\stop.cmd');
  assert.equal(await halt.closed, 0);
  assert.match(halt.text, /файлы можно заменять/);
  assert.equal(await version(), null);
  await first.closed;
  cpSync(PACKAGE, APP, { recursive: true, force: true });
  // The next version differs in the mark of its build.
  const worker = join(APP, 'dist', 'sw.js');
  writeFileSync(worker, readFileSync(worker, 'utf8').replace(/const VERSION = "([^"]+)"/, 'const VERSION = "$1-next"'));
} else {
  step('Обновление: исходники изменились, сервер переходит на новую сборку');
  appendFileSync(join(APP, 'src', 'styles.css'), '\n.smoke-update { color: inherit; }\n');
}
const third = doubleClick('2027go-windows.cmd');
const updated = await until('новая сборка', async () => {
  const now = await version();
  return now && now.build !== started.build ? now : null;
}, 3 * 60_000);
if (!PACKAGE) assert.match(third.text, /перезапускаю на новую/);
assert.notEqual(updated.build, started.build);
await first.closed;

step('Автозапуск: файл в «Автозагрузке», сервер без окна, выключение');
await stop();
await third.closed;
const on = doubleClick('launch\\windows\\autostart-on.cmd');
assert.equal(await on.closed, 0);
assert.ok(existsSync(STARTUP));
if (PACKAGE) assert.ok(readFileSync(STARTUP, 'utf16le').includes(join(APP, 'node', 'node.exe')), 'автозапуск берёт Node.js из пакета');
await until('сервер из автозапуска', version, 30_000);
await stop();
// The next sign-in: Windows runs the file from the Startup folder.
assert.equal(spawnSync('wscript.exe', ['//B', STARTUP]).status, 0);
assert.equal((await until('сервер после входа', version, 30_000)).build, updated.build);
const off = doubleClick('launch\\windows\\autostart-off.cmd');
assert.equal(await off.closed, 0);
assert.ok(!existsSync(STARTUP));
await stop();

step('Порт занят другой программой: понятное сообщение, другой адрес не выбирается');
const { createServer } = await import('node:http');
const other = createServer((_, response) => response.end('другая программа'));
await new Promise((done) => other.listen(2027, '127.0.0.1', done));
const busy = doubleClick('2027go-windows.cmd');
await busy.closed;
assert.match(busy.text, /Порт 2027 занят другой программой/);
other.close();

rmSync(DATA, { recursive: true, force: true });
console.log('\nЗапуск на Windows без Cloudflare: всё прошло.');
process.exit(0);
