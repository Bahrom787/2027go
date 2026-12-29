#!/usr/bin/env node
/**
 * The launcher of 2027go on Windows and macOS: started by a double click on 2027go-windows.cmd or
 * 2027go-macos.command (and by the files in launch/), never by typing commands.
 *
 *   start (default)  installs what is needed and builds the app the first time and after an update, starts the home
 *                    server and opens the app in the browser;
 *   autostart-on/off the home server starts by itself, hidden, when the person signs in to the computer;
 *   share-on/off     the laptop and the phone reach this computer through Tailscale Serve (inside the person's tailnet only);
 *   stop             stops the home server, so that the files of the app can be replaced with a new version;
 *   info             the version, the addresses and the setup code.
 *
 * The ready package for Windows (scripts/package-windows.mjs) carries the built app and Node itself: launch/kind.txt
 * says "ready" there, and nothing is installed or built on the person's computer. In the source it says "source".
 *
 * It uses Node's own modules only. Messages are in Russian: the launcher is for the owner.
 */
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 2027;
const LOCAL = `http://localhost:${PORT}/`;
const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const SERVER = join(ROOT, 'dist-server', 'main.js');
/** "ready" in the package that carries the built app, "source" in the archive of the repository. Each archive brings its own file, so unpacking one over the other switches the way of starting too. */
const READY = existsSync(join(ROOT, 'launch', 'kind.txt')) && readFileSync(join(ROOT, 'launch', 'kind.txt'), 'utf8').trim() === 'ready';
const NODE_FLAGS = ['--disable-warning=ExperimentalWarning'];

const say = (...lines) => console.log(lines.join('\n'));
const line = () => say('');

function dataDir() {
  if (process.env.GO2027_DATA) return process.env.GO2027_DATA;
  if (WIN) return join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), '2027go');
  if (MAC) return join(homedir(), 'Library', 'Application Support', '2027go');
  return join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), '2027go');
}

async function waitEnter() {
  if (!process.stdin.isTTY) return;
  say('', 'Нажмите Enter, чтобы закрыть это окно.');
  await new Promise((done) => {
    process.stdin.resume();
    process.stdin.once('data', () => done());
  });
  process.stdin.pause();
}

async function fail(...lines) {
  line();
  say(...lines);
  // The Windows file waits for a key itself after an error; elsewhere the window would close at once.
  if (process.env.GO2027_CMD !== '1') await waitEnter();
  process.exit(1);
}

// ——— Node, dependencies, build ———

function checkNode() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  // node:sqlite needs no flag since Node 22.13.
  return major > 22 || (major === 22 && minor >= 13);
}

const hashOf = (...parts) => createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 16);

/** What the build depends on: the sources and their sizes and change times. */
function sourcesStamp() {
  const entries = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else {
        const info = statSync(path);
        entries.push(`${path.slice(ROOT.length)}:${info.size}:${Math.trunc(info.mtimeMs)}`);
      }
    }
  };
  for (const dir of ['src', 'server', 'public']) if (existsSync(join(ROOT, dir))) walk(join(ROOT, dir));
  for (const file of ['index.html', 'package.json', 'package-lock.json', 'vite.config.ts', 'vite.server.config.ts']) {
    if (existsSync(join(ROOT, file))) entries.push(`${file}:${readFileSync(join(ROOT, file), 'utf8').length}:${hashOf(readFileSync(join(ROOT, file), 'utf8'))}`);
  }
  return hashOf(...entries.sort());
}

function run(command, args) {
  // npm comes with Node and lies beside it. That folder goes first: right after Node is installed, Windows may not
  // have put it on the PATH of this window yet, and 2027go-windows.cmd then finds Node by its usual place.
  const env = { ...process.env };
  const name = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  env[name] = [dirname(process.execPath), env[name]].filter(Boolean).join(delimiter);
  const options = { cwd: ROOT, stdio: 'inherit', env };
  // npm on Windows is a .cmd file, which Node starts only through the shell. The arguments are fixed words.
  const result = WIN ? spawnSync(`${command}.cmd ${args.join(' ')}`, { ...options, shell: true }) : spawnSync(command, args, options);
  return result.status === 0;
}

async function ensureInstalled() {
  if (READY) return;
  const lock = join(ROOT, 'package-lock.json');
  const stamp = join(ROOT, 'node_modules', '.2027go-installed');
  const want = hashOf(readFileSync(lock, 'utf8'));
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === want) return;
  say('Первый запуск или обновление: устанавливаю нужные части (нужен интернет, 1–5 минут)…');
  if (!run('npm', ['ci', '--no-audit', '--no-fund'])) {
    await fail('Не удалось установить нужные части. Проверьте интернет и запустите этот файл ещё раз.', 'Ваши данные не затронуты.');
  }
  writeFileSync(stamp, want);
}

async function ensureBuilt() {
  if (READY) {
    if (existsSync(SERVER) && existsSync(join(ROOT, 'dist', 'index.html'))) return;
    await fail('В папке не хватает файлов приложения. Распакуйте архив ещё раз целиком («Извлечь все…») и запустите этот файл снова.', 'Ваши данные не затронуты.');
  }
  const stamp = join(ROOT, 'dist-server', '.2027go-built');
  const want = sourcesStamp();
  if (existsSync(SERVER) && existsSync(join(ROOT, 'dist', 'index.html')) && existsSync(stamp) && readFileSync(stamp, 'utf8') === want) return;
  say('Собираю приложение (меньше минуты)…');
  if (!run('npm', ['run', 'build:local'])) await fail('Не удалось собрать приложение. Пришлите текст выше в PR №18.', 'Ваши данные не затронуты.');
  writeFileSync(stamp, want);
}

const builtVersion = () => /const VERSION = "([^"]+)"/.exec(readFileSync(join(ROOT, 'dist', 'sw.js'), 'utf8'))?.[1] ?? 'unknown';

// ——— The running server ———

async function probe() {
  try {
    const answer = await fetch(`http://127.0.0.1:${PORT}/api/local/version`, { signal: AbortSignal.timeout(1500) });
    const body = await answer.json().catch(() => null);
    return body?.service === '2027go-local' ? body : { other: true };
  } catch (error) {
    return error?.cause?.code === 'ECONNREFUSED' || error?.name === 'TimeoutError' ? null : { other: true };
  }
}

function config() {
  try {
    return JSON.parse(readFileSync(join(dataDir(), 'config.json'), 'utf8'));
  } catch {
    return null;
  }
}

async function stopRunning() {
  const token = config()?.controlToken ?? '';
  await fetch(`http://127.0.0.1:${PORT}/api/local/stop`, { method: 'POST', headers: { 'x-local-control': token } }).catch(() => undefined);
  for (let i = 0; i < 40; i++) {
    if ((await probe()) === null) return true;
    await new Promise((done) => setTimeout(done, 250));
  }
  return false;
}

function openBrowser(url) {
  if (WIN) spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  else if (MAC) spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => undefined).unref();
}

// ——— Tailscale ———

function tailscaleCli() {
  const candidates = WIN
    ? ['tailscale', join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Tailscale', 'tailscale.exe')]
    : ['tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale'];
  for (const cli of candidates) {
    const result = spawnSync(cli, ['version'], { stdio: 'ignore' });
    if (result.status === 0) return cli;
  }
  return null;
}

function tailnetName(cli) {
  const result = spawnSync(cli, ['status', '--json'], { encoding: 'utf8' });
  if (result.status !== 0) return { running: false, name: null };
  try {
    const status = JSON.parse(result.stdout);
    return { running: status.BackendState === 'Running', name: (status.Self?.DNSName ?? '').replace(/\.$/, '') || null };
  } catch {
    return { running: false, name: null };
  }
}

function shared(cli) {
  const result = spawnSync(cli, ['serve', 'status', '--json'], { encoding: 'utf8' });
  return result.status === 0 && result.stdout.includes(`127.0.0.1:${PORT}`);
}

function remoteAddress() {
  const cli = tailscaleCli();
  if (!cli) return null;
  const { running, name } = tailnetName(cli);
  return running && name && shared(cli) ? `https://${name}/` : null;
}

// ——— Commands ———

function versionLine() {
  const { version, build } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  return `${version}${build ? `, сборка ${build}` : ''}`;
}

function info() {
  const remote = remoteAddress();
  const own = config();
  say(
    '',
    `  Версия:  ${versionLine()}`,
    `  Приложение на этом компьютере:  ${LOCAL}`,
    remote ? `  Для ноутбука и телефона (Tailscale): ${remote}` : '  Ноутбук и телефон: не подключены (см. docs/LOCAL.md, «Ноутбук и телефон»)',
    own ? `  Код установки синхронизации:  ${own.setupCode}` : '',
    `  Папка данных сервера:  ${dataDir()}`,
    '',
  );
}

async function start() {
  await ensureInstalled();
  await ensureBuilt();
  const running = await probe();
  if (running?.other) await fail(`Порт ${PORT} занят другой программой. Закройте её или перезагрузите компьютер и запустите снова.`, 'Номер порта не меняется сам: от него зависит, где браузер хранит ваши данные.');
  if (running && running.build === builtVersion()) {
    say('2027go уже работает — открываю.');
    openBrowser(LOCAL);
    info();
    await waitEnter();
    return;
  }
  if (running) {
    say('Работает предыдущая версия — перезапускаю на новую…');
    if (!(await stopRunning())) await fail('Не удалось остановить предыдущую версию. Перезагрузите компьютер и запустите снова.');
  }
  const child = spawn(process.execPath, [...NODE_FLAGS, SERVER, '--port', String(PORT)], { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'] });
  for (let i = 0; i < 40 && (await probe()) === null && child.exitCode === null; i++) await new Promise((done) => setTimeout(done, 250));
  if (child.exitCode !== null) await fail('Сервер не запустился. Текст ошибки — выше.');
  openBrowser(LOCAL);
  info();
  say(
    '  Это окно — домашний сервер. Пока оно открыто, работают синхронизация и обновления.',
    '  Приложение на этом компьютере работает и без него, если установлено (значок «Установить» в адресной строке).',
    WIN || MAC ? `  Чтобы сервер запускался сам и без окна: ${WIN ? 'launch\\windows\\autostart-on.cmd' : 'launch/macos/autostart-on.command'}` : '',
    '',
  );
  await new Promise((done) => child.on('exit', done));
}

async function stopServer() {
  const running = await probe();
  if (running === null) return say('Сервер 2027go не запущен: файлы можно заменять.');
  if (running.other) return say(`На порту ${PORT} работает другая программа, не 2027go. Её я не останавливаю.`);
  if (!(await stopRunning())) return fail('Не удалось остановить сервер. Перезагрузите компьютер.');
  say('Сервер 2027go остановлен: файлы можно заменять. Записи на месте, они хранятся не в этой папке.');
}

const AGENT = 'local.2027go.server';

async function autostart(on) {
  await ensureInstalled();
  await ensureBuilt();
  const args = [...NODE_FLAGS, SERVER, '--port', String(PORT), '--log-file'];
  if (WIN) {
    const folder = join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
    const file = join(folder, '2027go.vbs');
    if (!on) {
      rmSync(file, { force: true });
      return say('Автозапуск выключен. Сейчас работающий сервер остановится при выходе из Windows.');
    }
    const quote = (s) => `""${s}""`;
    // A script for Windows Script Host starts the server without a window. Unicode with a byte order mark, so that
    // a folder name in any language survives.
    const script = `' 2027go: домашний сервер при входе в Windows\r\nCreateObject("WScript.Shell").Run "${[process.execPath, ...args].map(quote).join(' ')}", 0, False\r\n`;
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(script, 'utf16le')]));
    if ((await probe()) === null) spawn('wscript', [file], { detached: true, stdio: 'ignore' }).unref();
    return say('Автозапуск включён: сервер будет запускаться сам, без окна, при входе в Windows.', `Файл: ${file}`);
  }
  if (MAC) {
    const file = join(homedir(), 'Library', 'LaunchAgents', `${AGENT}.plist`);
    const uid = process.getuid?.() ?? 0;
    spawnSync('launchctl', ['bootout', `gui/${uid}/${AGENT}`], { stdio: 'ignore' });
    if (!on) {
      rmSync(file, { force: true });
      return say('Автозапуск выключен, сервер остановлен.');
    }
    const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${AGENT}</string>
  <key>ProgramArguments</key>
  <array>${[process.execPath, ...args].map((a) => `<string>${escape(a)}</string>`).join('')}</array>
  <key>WorkingDirectory</key><string>${escape(ROOT)}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
</dict>
</plist>
`;
    mkdirSync(dirname(file), { recursive: true });
    if ((await probe()) !== null) await stopRunning();
    writeFileSync(file, plist);
    const loaded = spawnSync('launchctl', ['bootstrap', `gui/${uid}`, file], { stdio: 'inherit' }).status === 0;
    return say(loaded ? 'Автозапуск включён: сервер работает и будет запускаться сам при входе в macOS.' : 'Файл автозапуска записан; сервер запустится при следующем входе в macOS.', `Файл: ${file}`);
  }
  say('Автозапуск настраивается на Windows и macOS. На Linux запускайте `npm start`.');
}

async function share(on) {
  const cli = tailscaleCli();
  if (!cli) {
    openBrowser('https://tailscale.com/download');
    return fail('Tailscale не найден. Откроется страница загрузки: установите Tailscale, войдите и запустите этот файл снова.');
  }
  const { running, name } = tailnetName(cli);
  if (!running) return fail('Tailscale установлен, но не подключён: откройте Tailscale, войдите в свою учётную запись и запустите этот файл снова.');
  if (!on) {
    spawnSync(cli, ['serve', '--https=443', 'off'], { stdio: 'inherit' });
    return say('Доступ для ноутбука и телефона выключен.');
  }
  say('Включаю доступ для своих устройств через Tailscale (только внутри вашей сети Tailscale, не в интернет)…');
  // Serve, not Funnel: the address is reachable from the person's own devices only.
  const result = spawnSync(cli, ['serve', '--bg', '--https=443', `http://127.0.0.1:${PORT}`], { stdio: 'inherit' });
  if (result.status !== 0) return fail('Не получилось. Если Tailscale показал ссылку — откройте её, разрешите HTTPS-сертификаты и запустите этот файл снова.');
  say('', `Готово. Адрес для ноутбука и телефона: https://${name}/`, 'Откройте его на устройстве, где тоже установлен и подключён Tailscale.');
  if (name) writeFileSync(join(dataDir(), 'address.txt'), `https://${name}/\n`);
  if ((await probe()) === null) say('', `Сейчас сервер 2027go не запущен, и адрес не откроется. Запустите ${WIN ? '2027go-windows.cmd или launch\\windows\\autostart-on.cmd' : '2027go-macos.command или launch/macos/autostart-on.command'}.`);
}

const command = process.argv[2] ?? 'start';
if (!checkNode()) {
  openBrowser('https://nodejs.org/');
  await fail(`Нужен Node.js 22.13 или новее, установлен ${process.versions.node}.`, 'Откроется страница загрузки: установите версию LTS и запустите этот файл снова.');
}
mkdirSync(dataDir(), { recursive: true });
switch (command) {
  case 'start':
    await start();
    break;
  case 'autostart-on':
  case 'autostart-off':
    await autostart(command === 'autostart-on');
    await waitEnter();
    break;
  case 'share-on':
  case 'share-off':
    await share(command === 'share-on');
    await waitEnter();
    break;
  case 'stop':
    await stopServer();
    await waitEnter();
    break;
  case 'info':
    info();
    await waitEnter();
    break;
  default:
    await fail(`Неизвестная команда: ${command}`);
}
