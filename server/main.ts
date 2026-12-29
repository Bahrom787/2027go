/**
 * Starts the home server: `node dist-server/main.js [--port 2027] [--data <folder>] [--no-sync] [--log-file]`.
 * Usually started by the launcher (scripts/launch.mjs) or by the autostart entry it writes.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PORT, dataDir, fileLog, startLocalServer } from './local';

const args = process.argv.slice(2);
const value = (name: string) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const dir = value('--data') ?? dataDir();
const port = Number(value('--port') ?? DEFAULT_PORT);
const toFile = args.includes('--log-file') ? fileLog(dir) : null;
const log = (line: string) => {
  console.log(line);
  toFile?.(line);
};

startLocalServer({ root: value('--root') ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'dist'), dir, port, sync: !args.includes('--no-sync'), log })
  .then((server) => {
    const stop = () => void server.close().then(() => process.exit(0));
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  })
  .catch((error: NodeJS.ErrnoException) => {
    log(error.code === 'EADDRINUSE' ? `порт ${port} уже занят другой программой` : error.code === 'NO_APP' ? 'приложение не собрано: запустите 2027go-windows.cmd или 2027go-macos.command' : `не удалось запустить сервер: ${error.message}`);
    process.exit(error.code === 'EADDRINUSE' ? 3 : 1);
  });
