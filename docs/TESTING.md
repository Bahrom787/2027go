# Тестирование

```bash
npm run check   # типы, lint, тесты, сборка
npm test        # только тесты
```

То же выполняется в GitHub Actions на каждый push и Pull Request.

## Что покрыто (области из раздела 24 ТЗ)

| Область | Состояние | Где |
|---|---|---|
| Расчёт прогресса | покрыто | `domain/progress.test.ts` |
| Годовой календарь, все 365 дней | покрыто | `domain/dates.test.ts`, `domain/schedule.test.ts` |
| Часовой пояс Asia/Tashkent | покрыто | `domain/dates.test.ts` |
| Повторяющиеся события | покрыто | `domain/day.test.ts`, `e2e/planning.spec.ts` |
| Перенос задач | покрыто | `domain/adaptive.test.ts`, `e2e/planning.spec.ts` |
| Конфликты расписания | покрыто | `domain/day.test.ts`, `App.test.tsx` |
| Дневные и недельные лимиты | покрыто | `domain/schedule.test.ts`, `domain/adaptive.test.ts` |
| Защита времени сна | покрыто | `domain/day.test.ts` |
| Сохранение после перезапуска | покрыто | `storage/storage.test.ts`, `e2e` |
| Миграции данных и базы IndexedDB | покрыто | `storage/storage.test.ts`, `e2e/planning.spec.ts` |
| Сохранность ручных изменений | покрыто | `domain/part2.test.ts`, `e2e/part2.spec.ts` |
| Напоминания, тихие часы | покрыто | `domain/part2.test.ts`, `e2e/part2.spec.ts` |
| Учёба: повторение, баллы, слабые темы, подтемы, каталоги, план | покрыто | `domain/study.test.ts`, `e2e/study.spec.ts` |
| Планирование повторения в свободное время | покрыто | `domain/reviewplan.test.ts`, `e2e/study.spec.ts` |
| Файл учёбы: запись, чтение, проверка содержимого | покрыто | `storage/storage.test.ts`, `e2e/study.spec.ts` |
| Каратэ: состав и целостность энциклопедии, поиск, избранное, дневник | покрыто | `domain/karate.test.ts`, `e2e/karate.spec.ts` |
| Скрытие разделов, меню на телефоне, длительность привычек, упражнения | покрыто | `storage/storage.test.ts`, `domain/karate.test.ts`, `e2e/karate.spec.ts` |
| Привычки: периодичность, пауза, история, напоминания | покрыто | `domain/habits.test.ts`, `e2e/life.spec.ts` |
| Самочувствие, сон, анализ нагрузки, режим восстановления, заметки | покрыто | `domain/wellbeing.test.ts`, `e2e/life.spec.ts` |
| Поступление: каталог, источники и статусы, прогресс, сроки, сравнение | покрыто | `domain/admission.test.ts`, `storage/storage.test.ts`, `e2e/admission.spec.ts` |
| Повторяющиеся задачи | покрыто | `domain/study.test.ts`, `state/reducer.test.ts`, `e2e/study.spec.ts` |
| Копия, восстановление, повреждённые файлы | покрыто | `storage/storage.test.ts`, `e2e/app.spec.ts` |
| Локализация | покрыто | `App.test.tsx`, `e2e/app.spec.ts` |
| Нет скрытых сетевых запросов, нет звука | покрыто | `silence.test.ts`; каждый сценарий `e2e` падает при запросе наружу |
| CRUD основных сущностей | покрыто | цели, задачи, события, шаблоны, цели месяца, каникулы: `state/reducer.test.ts`, сценарии |
| Темы | частично | переключение и сохранение темы в `e2e/app.spec.ts` |
| Адаптивность | покрыто | `e2e/part2.spec.ts`: все экраны на 320, 375, 390, 768, 1024, 1440, 1920, 2560 и 3840 px |
| Защита приватных данных | частично | проверка импорта, запрет сети |
| Offline, PWA, интеграции | нет | этапы 6 и 8 |

## Сценарии в браузере

```bash
npm run e2e                      # нужен браузер Playwright: npx playwright install chromium
PW_CHANNEL=chrome npm run e2e    # или установленный Chrome
```

Сценарии идут по собранному приложению на двух размерах экрана. Каждый сценарий падает,
если страница пишет ошибку в консоль или обращается за пределы приложения.

Личная конфигурация в репозиторий не попадает. Проверить свой файл:
`PERSONAL_CONFIG=путь/к/файлу npm run e2e -- -g "personal configuration"`.
