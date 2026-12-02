# Campfire Retro

Ретроспектива для команды у ночного костра, прямо в браузере. Заходите по ссылке, садитесь к огню
и пишите карточки «Хорошо / Плохо / Предложения». Итоги можно выгрузить в Markdown или HTML.

Регистрация не нужна. Остальное найдёте сами.

## Запуск

Нужны Docker и Docker Compose v2.

```sh
git clone git@github.com:dimmarch/vibe-retro.git
cd vibe-retro
cp .env.example .env
docker compose up -d --build
```

Откройте <http://localhost:8080>. Порт и остальные настройки задаются в `.env`, описания — в `.env.example`.
Перед публикацией в интернет поменяйте `POSTGRES_PASSWORD`.

Остановить: `docker compose down`, вместе с данными — `docker compose down -v`.

## Разработка

Нужны Node.js 22 и pnpm 10. Подробности для людей и агентов — в [AGENTS.md](AGENTS.md).

## Лицензия

Код распространяется под лицензией [MIT](LICENSE).
Звуки взяты с Wikimedia Commons, авторы и лицензии указаны в [CREDITS.md](apps/web/public/sounds/CREDITS.md).
