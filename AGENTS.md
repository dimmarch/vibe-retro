# AGENTS.md

Руководство для агентов и разработчиков. Как запустить проект как пользователь — в [README.md](README.md).

## Проект

Campfire Retro — браузерная 3D-ретроспектива. Участники сидят у костра (вид от первого лица), пишут карточки
«Хорошо / Плохо / Предложения», группируют их в стопки, голосуют пинами и экспортируют итоги в Markdown/HTML.
Одна комната = одна ретро; состояние синхронизируется через WebSocket.

Монорепозиторий на pnpm workspaces, везде TypeScript (strict, ESM).

| Пакет | Назначение |
| --- | --- |
| `apps/api` (`@campfire/api`) | Fastify REST + WebSocket `/ws`, Postgres через drizzle, фото через sharp |
| `apps/web` (`@campfire/web`) | Vite + React 18 + react-three-fiber/drei, zustand, react-router |
| `packages/shared` (`@campfire/shared`) | Протокол, типы, константы, zod-схемы. Подключается как TS-исходники, без сборки |

## Где что лежит

### `apps/api/src`

- `server.ts` — точка входа: конфиг, БД, `PresenceHub`, WebSocket, graceful shutdown.
- `app.ts` — `buildApp(deps)`: сборка Fastify и регистрация роутов. Зависимости (`db`, `broadcaster`, `moderator`) инжектятся, тесты подставляют свои.
- `config.ts` — чтение переменных окружения.
- `db/schema.ts` — схема drizzle; `db/client.ts` — Postgres или PGlite и применение миграций из `apps/api/drizzle/`.
- `routes/` — HTTP-эндпоинты по доменам: `rooms`, `users`, `cards`, `voting`, `admin`, `photos`, `presets`, `export`.
- `services/` — бизнес-логика без HTTP: карточки, стопки, пины/голоса, фото, экспорт.
- `realtime/` — WebSocket: `ws.ts` (транспорт), `hub.ts` (комнаты, рассылка, баны, тики), `presence.ts` (состояние игроков), `seating.ts` (места на брёвнах).
- `errors.ts` — `HttpError`; тексты ошибок для пользователя на русском.
- `scripts/` — генерация аватаров-пресетов (`faces.ts` описывает пиксельные лица 16×16).
- `assets/presets/` — встроенные PNG-аватары.

### `apps/web/src`

- `App.tsx` — маршруты: `/` (главная), `/r/:roomId` (комната), `/dev/gear` (галерея аксессуаров, только в dev).
- `pages/` — страницы; `Room.tsx` собирает сцену, HUD и модалки.
- `scene/` — всё 3D: мир, костёр, персонажи, доска, декор, взаимодействия (`interaction.ts`), коллизии, раскладки.
- `ui/` — 2D-интерфейс поверх сцены: HUD, хотбар, модалки, оверлей доски, выбор фото и одежды.
- `state/` — zustand-сторы (`room.ts` — состояние комнаты с сервера, `ui.ts` — UI и режимы курсора, `identity.ts` — локальный пользователь).
- `net/` — WebSocket-клиент и сессия; `api/client.ts` — REST-клиент.
- `input/` — клавиатура и pointer lock; `audio/` — фоновые звуки.
- `runtimeConfig.ts` — читает `/config.js`, который контейнер `web` генерирует при старте (`PUBLIC_URL`).

### `packages/shared/src`

`protocol.ts` (сообщения WebSocket и DTO), `schemas.ts` (zod), `constants.ts` (лимиты, сцена, настройки комнаты по умолчанию),
`seats.ts`, `stacks.ts`, `outfit.ts`. Если меняется контракт между клиентом и сервером, начинайте отсюда.

### Прочее

- `e2e/smoke.spec.ts` — дымовой Playwright-тест против поднятого стека.
- `docker-compose.yml`, `apps/*/Dockerfile`, `apps/web/nginx.conf` — прод-сборка: наружу открыт только nginx (`WEB_PORT`),
  он проксирует `/api/` и `/ws` в `api`.
- `docs/` — локальные спеки и планы, в git не попадают (`.gitignore`).

## Команды

```sh
pnpm i                                            # зависимости (Node 22, pnpm 10 через corepack)
pnpm test                                         # vitest во всех пакетах
pnpm typecheck                                    # tsc --noEmit во всех пакетах
pnpm --filter @campfire/web test board-layout   # тесты одного пакета, фильтр по имени файла
pnpm e2e                                          # Playwright, нужен поднятый стек (BASE_URL, по умолчанию :8080)

docker compose --profile debug up -d db-debug     # только Postgres на localhost:5432
UPLOADS_DIR=./uploads pnpm --filter @campfire/api dev
pnpm --filter @campfire/web dev                   # http://localhost:5173, проксирует /api и /ws на :3000

pnpm --filter @campfire/api db:generate           # миграция после правки db/schema.ts
pnpm --filter @campfire/api gen:presets           # перегенерировать встроенные аватары
docker compose up -d --build                      # весь стек как в проде
```

Переменные окружения описаны в `.env.example`. В dev API дополнительно читает `DATABASE_URL`
(по умолчанию `postgres://campfire:campfire@localhost:5432/campfire`), `UPLOADS_DIR`, `PRESETS_DIR` и `LOG_LEVEL`.

## Тесты

- Тесты лежат в `test/` каждого пакета, не рядом с исходниками.
- API тестируется через `buildTestApp()` из `apps/api/test/helpers.ts`: Fastify `inject` поверх PGlite в памяти,
  Postgres не нужен. Тесты на настоящем Postgres включаются переменной `TEST_PG_URL` (одноразовая БД).
- Web — vitest + jsdom + Testing Library. В `test/setup.ts` есть заглушка canvas; three/r3f в компонентных тестах мокаются.
  Чистую логику сцены (раскладки, коллизии, позы) выносите в `.ts`-модули и тестируйте напрямую.
- Работа ведётся через TDD: сначала падающий тест, потом код.
- Перед коммитом должны проходить `pnpm test` и `pnpm typecheck`.

## Соглашения

- Коммиты — Conventional Commits со scope пакета: `feat(web): …`, `fix(api): …`, `feat(shared): …`, `test(web): …`.
  Сообщение на английском, описывает поведение, а не реализацию.
- Комментарии в коде — на английском. Тексты интерфейса и ошибок для пользователя — на русском.
- Схема БД меняется только через новую миграцию drizzle. Уже закоммиченные миграции не редактируются.
- Сервер — источник правды: клиент шлёт намерения, сервер валидирует их (zod из `shared`) и рассылает состояние.
- Новые зависимости добавляйте в тот пакет, где они нужны, а не в корень.
- README намеренно минимальный: не описывайте в нём фичи и секреты сцены — игроки должны находить их сами.
  Технические подробности добавляйте сюда.

## Сторонние ассеты

Звуки в `apps/web/public/sounds` взяты с Wikimedia Commons. При добавлении или замене обновите
`apps/web/public/sounds/CREDITS.md` (автор, лицензия, источник, что изменено).
