#!/bin/bash
# 2027go на macOS: двойной щелчок по этому файлу запускает приложение и домашний сервер.
cd "$(dirname "$0")" || exit 1
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  echo
  echo "Не найден Node.js. Он нужен один раз, чтобы запускать 2027go на этом компьютере."
  echo "Сейчас откроется страница загрузки: скачайте версию LTS для macOS, установите её"
  echo "и снова дважды щёлкните по этому файлу."
  open "https://nodejs.org/"
  read -r -p "Нажмите Enter, чтобы закрыть окно." _
  exit 1
fi
exec node --disable-warning=ExperimentalWarning scripts/launch.mjs "$@"
