# suggest-event — заявки с формы «Добавить событие»

Форма на сайте (`index.html`, кнопка «Добавить событие», а также анкета
специалиста) отправляет сюда JSON:

```json
{ "link": "…", "when": "5 сентября в 17:00", "place": "…", "desc": "…", "tg": "@nick", "page": "https://…" }
```

Функция делает две независимые вещи:

1. сохраняет заявку в таблицу `public.event_suggestions`
   (`db/event-suggestions.sql`);
2. присылает тебе уведомление в Telegram.

| Что случилось | Что видит человек на сайте | Что видишь ты |
| --- | --- | --- |
| Всё получилось | «отправлено» | строка в таблице и сообщение в Telegram |
| База не приняла | «отправлено» | сообщение в Telegram с пометкой «⚠️ Не сохранилась в базу» |
| Telegram не принял | «отправлено» | только строка в таблице |
| Не получилось ни то, ни другое | ошибка, можно отправить ещё раз | только записи в логах функции |

## Таблица заявок

Смотреть: Supabase → **Table Editor** → `event_suggestions`.

| Колонка | Что в ней |
| --- | --- |
| `link`, `when`, `place`, `desc`, `page` | поля формы |
| `tg` | Telegram для связи |
| `status` | `new` (по умолчанию) → `in_progress` → `done` или `rejected`; меняешь вручную |
| `created_at` | когда пришла (в UTC) |

Длинная анкета специалиста приходит несколькими строками с пометкой
`[Специалист · Имя · 1/2]` в `desc`.

В таблице контакты людей: RLS включён, политик нет, у `anon` и
`authenticated` прав нет. Не добавляй ей публичных политик.

## Применить изменения (всё в браузере)

Порядок важен: сначала таблица, потом функция.

### 1. Создать таблицу

1. Открой <https://supabase.com/dashboard/project/atteifmwatognibmzyac/sql/new>.
2. Вставь целиком содержимое `db/event-suggestions.sql` → **Run**.
3. Должно появиться «Success. No rows returned».

### 2. Обновить функцию

1. Открой <https://supabase.com/dashboard/project/atteifmwatognibmzyac/functions>
   → `suggest-event` → вкладка с кодом.
2. Выдели весь код в `index.ts`, вставь вместо него новый из
   `supabase/functions/suggest-event/index.ts`.
3. Нажми **Deploy updates**. Старая версия перезапишется, отката в редакторе
   нет (прежний код остаётся в git).
4. В настройках функции проверь, что проверка JWT (**Verify JWT**)
   **выключена**: запрос идёт из браузера без Supabase JWT.

`SUPABASE_URL` и ключ service role Supabase передаёт функции сам, добавлять
их в секреты не нужно.

### 3. Проверить

1. Сайт → «Добавить событие» → описание «тест» → «Отправить».
2. В Telegram пришло сообщение **без** пометки «⚠️».
3. В **Table Editor** → `event_suggestions` появилась строка; тестовую можно
   удалить.

Если что-то не так: Supabase → **Edge Functions** → `suggest-event` → **Logs**.

## Фото из анкет специалистов

Лежат в Supabase → **Storage** → `suggestion-photos` (хранилище закрытое,
максимум 5 МБ, jpg/png/webp). В тексте заявки есть строка «Фото в базе: …» с
именем файла. Копия по-прежнему приходит в Telegram через `report-bug`.

## Разовая настройка Telegram (уже сделана для работающей функции)

1. В Telegram открой `@BotFather` → `/newbot` → сохрани токен.
2. Напиши боту любое сообщение и открой в браузере
   `https://api.telegram.org/bot<ТВОЙ_ТОКЕН>/getUpdates` — число в
   `"chat":{"id": …}` это твой chat_id.
3. Supabase → **Edge Functions** → **Secrets**: добавь `TELEGRAM_BOT_TOKEN`
   и `ALLOWED_CHAT_ID`.

## Адрес эндпоинта

`https://atteifmwatognibmzyac.functions.supabase.co/suggest-event`

Он зашит в `index.html` — константа `SUGGEST_ENDPOINT` в блоке
`<script type="text/x-dc">`. Если сменится project-ref, поправить там.

## Отчёт о ночном сборе

Второе Telegram-уведомление от системы — итог прогона коллектора (список
площадок и счётчики) — шлёт не эта функция, а сам коллектор:
`collector/lib/notify.mjs`, секреты `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`
в GitHub Actions. Можно использовать того же бота и тот же chat_id.
