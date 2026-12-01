# Campfire Retro

Ретроспектива для команды у ночного костра: участники заходят по ссылке, садятся на брёвна вокруг огня
(вид от первого лица, пиксельный лес), пишут карточки «Хорошо / Плохо / Действия» и смотрят их на общей доске.
Результат выгружается в Markdown или HTML.

Состав монорепозитория (pnpm workspaces):

| Пакет | Что внутри |
| --- | --- |
| `apps/api` | Fastify + WebSocket (`/ws`), Postgres через drizzle, обработка фото через sharp |
| `apps/web` | Vite + React + three.js (react-three-fiber) |
| `packages/shared` | Общие типы, константы и схемы (TypeScript-исходники) |

## Запуск в Docker

Нужны Docker и Docker Compose v2.

```sh
cp .env.example .env
docker compose up -d --build
```

Откройте <http://localhost:8080> (или порт из `WEB_PORT`). Наружу открыт только веб-порт:
nginx отдаёт фронтенд и проксирует `/api/` и `/ws` в контейнер `api`. Postgres и API наружу не публикуются.

- Миграции БД применяются автоматически при старте `api`.
- Данные хранятся в томах `pgdata` (Postgres) и `uploads` (загруженные фото).
- `api` ждёт готовности `db`, `web` — готовности `api` (healthchecks: `pg_isready` и `GET /api/health`).
- `docker compose restart api` безопасен: открытые вкладки покажут «Переподключение…» и вернутся на свои места
  (место держится `SEAT_GRACE_SECONDS` секунд).
- Остановить: `docker compose down` (с удалением данных — `docker compose down -v`).

### Переменные окружения

Все переменные задаются в `.env` (шаблон — `.env.example`); у каждой есть значение по умолчанию.

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `WEB_PORT` | `8080` | Внешний порт веб-интерфейса — единственный открытый наружу |
| `API_PORT` | `3000` | Внутренний порт API |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `campfire` | Учётные данные Postgres; из них собирается `DATABASE_URL` для API |
| `MAX_UPLOAD_MB` | `5` | Максимальный размер загружаемого фото, МБ (jpeg/png/webp) |
| `PHOTO_SIZE` | `256` | Сторона квадратного фото после центр-кропа, px |
| `SEAT_GRACE_SECONDS` | `10` | Сколько секунд место держится за отвалившимся участником |
| `TICK_HZ` | `15` | Частота рассылки позиций игроков, Гц |
| `PRESETS_DIR` | пусто | Папка на хосте со своим пулом аватаров; пусто — встроенные |
| `PUBLIC_URL` | пусто | Базовый URL для «Скопировать ссылку» (например, `https://retro.example.com`); пусто — origin браузера |
| `DB_PORT` | `5432` | Порт Postgres на хосте — только для профиля `debug` |

Пример: `WEB_PORT=9090 docker compose up -d` поднимет интерфейс на <http://localhost:9090>.

`PUBLIC_URL` нужен, если пользователи заходят не по тому адресу, который видит браузер
(например, за внешним reverse-proxy). Он попадает во фронтенд через `/config.js`,
который контейнер `web` генерирует при старте.

### Отладка: профиль `debug`

Профиль `debug` публикует на хост порт API (`API_PORT`) и порт Postgres (`DB_PORT`):

```sh
docker compose --profile debug up -d            # весь стек + проброс портов
docker compose --profile debug up -d db-debug   # только Postgres на localhost:${DB_PORT}
```

## Разработка

Нужны Node.js 22 и pnpm 10 (`corepack enable` подхватит версию из `packageManager`).

```sh
pnpm i
docker compose --profile debug up -d db-debug   # Postgres на localhost:5432 (campfire/campfire)
UPLOADS_DIR=./uploads pnpm --filter @campfire/api dev
pnpm --filter @campfire/web dev
```

Фронтенд — <http://localhost:5173>; Vite проксирует `/api` и `/ws` на `localhost:3000`.
API читает те же переменные, что и в Docker, плюс `DATABASE_URL`
(по умолчанию `postgres://campfire:campfire@localhost:5432/campfire`), `UPLOADS_DIR` (по умолчанию `/data/uploads`),
`PRESETS_DIR` (по умолчанию `apps/api/assets/presets`) и `LOG_LEVEL` (по умолчанию `info`).
Если порт 5432 занят, задайте `DB_PORT` и соответствующий `DATABASE_URL`.

После изменения `apps/api/src/db/schema.ts` сгенерируйте миграцию: `pnpm --filter @campfire/api db:generate`.

## Тесты

```sh
pnpm test        # vitest во всех пакетах (API использует встроенный PGlite, Postgres не нужен)
pnpm typecheck   # tsc --noEmit во всех пакетах
```

Дымовой e2e (Playwright) проверяет сценарий «создать комнату → представиться → добавить карточку →
увидеть её во второй вкладке → экспорт» против запущенного стека:

```sh
pnpm exec playwright install chromium   # один раз
docker compose up -d --build
pnpm e2e                                # BASE_URL=http://localhost:9090 pnpm e2e — для другого адреса
```

## Свои аватары-пресеты

Пресеты — это PNG-файлы в одной папке; имя файла без расширения служит идентификатором
(`bottts-1.png` → `bottts-1`). При выборе фото участнику показываются 5 случайных пресетов.

- **Docker:** положите свои `*.png` (желательно квадратные, от 256×256) в папку на хосте и укажите её в `.env`:
  `PRESETS_DIR=/srv/campfire/presets`, затем `docker compose up -d`. Папка монтируется в `api` только на чтение.
  Пустой `PRESETS_DIR` — встроенный набор из `apps/api/assets/presets`.
- **Разработка:** `PRESETS_DIR=/путь/к/папке pnpm --filter @campfire/api dev`.
- Встроенный набор можно перегенерировать: `pnpm --filter @campfire/api gen:presets`.

## Credits / Лицензии аватаров

Встроенные аватары-пресеты (`apps/api/assets/presets`) сгенерированы библиотекой [DiceBear](https://www.dicebear.com/):

| Стиль | Автор / источник | Лицензия |
| --- | --- | --- |
| [Fun Emoji](https://www.dicebear.com/styles/fun-emoji/) | Davis Uche | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Big Smile](https://www.dicebear.com/styles/big-smile/) | Ashley Seo | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Bottts](https://www.dicebear.com/styles/bottts/) | Pablo Stanley ([bottts.com](https://bottts.com/)) | Free for personal and commercial use |
| [Thumbs](https://www.dicebear.com/styles/thumbs/) | DiceBear | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

Изображения изменены: отрисованы в PNG 256×256 с фиксированными seed (`scripts/gen-presets.ts`).

## Звуки

Короткие звуки леса (`apps/web/public/sounds`) взяты с Wikimedia Commons, обрезаны и переконвертированы в моно MP3. Подробности — в [CREDITS.md](apps/web/public/sounds/CREDITS.md).

| Файл | Название / автор | Лицензия | Источник |
| --- | --- | --- | --- |
| `owl.mp3` | «Tawny owl calling at night in Tuntorp, Brastad, Sweden» / W.carter | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [Commons](https://commons.wikimedia.org/wiki/File:Tawny_owl_calling_at_night_in_Tuntorp,_Brastad,_Sweden.ogg) |
| `bird-1.mp3`, `bird-3.mp3` | «Nachtigall» (соловей) / Membeth | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [Commons](https://commons.wikimedia.org/wiki/File:Nachtigall.ogg) |
| `bird-2.mp3` | «Steinkauz» (домовый сыч) / Rabe19 | Public domain | [Commons](https://commons.wikimedia.org/wiki/File:Steinkauz.OGG) |

Записи изменены: вырезаны фрагменты, добавлены fade in/out, нормализована громкость.
