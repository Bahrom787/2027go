/**
 * Puts together the ready package for Windows: the built app, the home server and Node itself, so that the owner
 * only unpacks it and double-clicks 2027go-windows.cmd. Nothing is installed or built on their computer.
 *
 *   npm ci && npm run build:local
 *   node scripts/package-windows.mjs <empty output folder> <commit>
 *
 * It runs on Windows in CI (.github/workflows/windows.yml), because it takes the Node it is started with.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [out, commit] = [resolve(process.argv[2]), process.argv[3] ?? ''];
if (process.platform !== 'win32') throw new Error('The package carries node.exe: make it on Windows.');
if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('The second argument is the full commit the package is made from.');
if (existsSync(out) && readdirSync(out).length > 0) throw new Error(`${out} is not empty`);

const from = (...parts) => join(ROOT, ...parts);
const to = (...parts) => join(out, ...parts);
mkdirSync(to('node'), { recursive: true });

for (const path of ['dist', 'dist-server', '2027go-windows.cmd', 'launch/windows', 'scripts/launch.mjs', 'docs/test-data/2027-test-data.json']) cpSync(from(path), to(path), { recursive: true });
writeFileSync(to('launch', 'kind.txt'), 'ready\r\n');

const { version } = JSON.parse(readFileSync(from('package.json'), 'utf8'));
// "type" makes Node read dist-server/main.js as a module; "build" is shown in the window of the launcher.
writeFileSync(to('package.json'), `${JSON.stringify({ name: '2027go', private: true, version, build: commit.slice(0, 7), type: 'module' }, null, 2)}\n`);

// Node and its licence, exactly as they come in the official distribution.
cpSync(process.execPath, to('node', 'node.exe'));
cpSync(join(dirname(process.execPath), 'LICENSE'), to('node', 'LICENSE'));

// Notepad of any Windows shows Russian text right when the file starts with a byte order mark.
const guide = readFileSync(from('launch', 'windows', 'README-RU.txt'), 'utf8').replace(/\r\n/g, '\n').replaceAll('{version}', version).replaceAll('{build}', commit.slice(0, 7));
writeFileSync(to('README-RU.txt'), `\ufeff${guide.replaceAll('\n', '\r\n')}`);
console.log(`2027go ${version} (${commit.slice(0, 7)}), Node ${process.versions.node}: ${out}`);
