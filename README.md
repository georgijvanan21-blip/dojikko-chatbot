# Персик Мизулиной 🍑♡

Самостоятельный чат-бот про аниме TikTok, эдиты, AMV, персонажей, звуки, тренды и фандомные мемы. Персик общается на русском в образе оригинальной додзикко-героини, регулярно обращается к собеседнику «Вась» и не копирует конкретного аниме-персонажа.

Визуальный стиль — jirai-kei / dark girly: тёмная сливово-чёрная основа, пудрово-розовые детали, банты, сердечки, декоративные рамки и немного японской эстетики.

Проект отдельный: собственный GitHub-репозиторий и отдельные таблицы Supabase. Его можно подключить к тому же Supabase-проекту, что и основной сайт, но данные чата изолированы таблицами с префиксом `peach_chat_`.


## Markdown в ответах Персика

Ответы ассистента отображаются как Markdown: заголовки, **жирный** и *курсивный* текст, списки, цитаты, ссылки, таблицы, встроенный код и блоки кода. Сообщения пользователя остаются обычным текстом.

В браузере используются закреплённые версии Marked 18.4.1 и DOMPurify 3.5.1, загружаемые как ES-модули с jsDelivr. DOMPurify очищает полученный HTML до вставки в чат; небезопасные теги и атрибуты не разрешены.

## Что уже реализовано

- Статический адаптивный интерфейс без сборки и серверного хостинга.
- GitHub Pages для публикации фронтенда.
- Supabase Anonymous Auth: посетителю не нужно регистрироваться.
- Приватная история сообщений в Postgres с RLS.
- Supabase Edge Function для проверки сессии, ограничения частоты сообщений и обращения к LLM.
- Три LLM-провайдера: OpenRouter, Groq и Google Gemini.
- API-ключи провайдеров хранятся только в Supabase Secrets, не в GitHub и не в браузере.
- Очистка истории текущей анонимной сессии.
- Последние 80 сообщений показываются в интерфейсе; последние 14 передаются модели как контекст.
- Ограничение на сервере: до 5 сообщений за 60 секунд на одну Supabase-сессию.

## Архитектура

```text
Посетитель
  │
  ▼
GitHub Pages (HTML + CSS + JavaScript)
  │
  ├── Supabase Anonymous Auth
  │      └── выдаёт пользовательскую сессию
  │
  ├── Supabase Database
  │      └── peach_chat_messages (RLS: только свои сообщения)
  │
  └── Supabase Edge Function: peach-chat
         ├── проверяет пользовательский JWT
         ├── применяет серверный лимит запросов
         ├── получает контекст из peach_chat_messages
         ├── вызывает выбранный LLM API
         └── сохраняет ответ
```

GitHub Pages — только статический фронтенд. LLM-ключ и Supabase secret/service-role key не должны попадать в `assets/config.js`, GitHub Actions variables, публичный репозиторий или браузер.

## 1. Создать Supabase-проект

1. Создай проект на [Supabase](https://supabase.com/dashboard) или используй проект основного сайта.
2. В **Authentication → Sign In / Providers** включи **Anonymous Sign-Ins**.
3. Открой **SQL Editor → New query**.
4. Скопируй и выполни целиком файл `supabase/migrations/001_peach_chat.sql`.
5. В **Project Settings → API** скопируй Project URL и Publishable key. Если в проекте остался legacy `anon` key, его тоже можно использовать.
6. Открой `assets/config.js` и замени заглушки:

```js
window.PEACH_CONFIG = {
  SUPABASE_URL: 'https://ВАШ_PROJECT_REF.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_ВАШ_ПУБЛИЧНЫЙ_КЛЮЧ'
};
```

Публичный publishable/anon key допустим во фронтенде при включённом RLS. **Не используй здесь** `sb_secret_...`, `service_role`, ключ LLM или пароль базы данных.

### Что создаёт SQL-миграция

- `public.peach_chat_messages` — история с `user_id`, ролью, текстом и временем.
- `public.peach_chat_rate_limits` — счётчик лимитов, закрытый от браузера.
- `public.peach_chat_take_rate_limit(uuid)` — функция, которую может вызвать только `service_role`.
- RLS-политики: пользователь может читать и удалять только свои записи. Добавление сообщений выполняет Edge Function с серверным ключом.
- SQL-права для `authenticated` (чтение/удаление под RLS) и `service_role` (серверное чтение/добавление/удаление после проверки пользовательского JWT).

Если используешь уже существующий Supabase-проект основного сайта, миграция не меняет его прежние таблицы. Не переименовывай таблицы и RPC, если не готов синхронно исправить обращения к ним в Edge Function.


## Если Edge Function пишет `permission denied for table peach_chat_messages`

Это не та же самая проверка, что права браузерной роли. Браузер читает историю под ролью `authenticated`, а Edge Function читает и записывает её через отдельный клиент, созданный с `SUPABASE_SECRET_KEYS` / `service_role`. RLS обходится этой ролью, но PostgreSQL всё равно проверяет обычные SQL-привилегии таблицы и схемы.

1. Открой Supabase Dashboard → **SQL Editor** → **New query**.
2. Выполни целиком `supabase/fixes/fix_peach_chat_message_permissions.sql` из этого репозитория.
3. В последней таблице результата проверь, что все поля `*_can_*` и `*_schema_usage` равны `true`.
4. Повтори отправку сообщения. SQL-фикс не удаляет историю.

Если ошибка остаётся, проверь в **Edge Functions → peach-chat → Logs**, что развёрнута именно эта функция и что runtime получил системную переменную `SUPABASE_SECRET_KEYS` (JSON-словарь, содержащий ключ `default`) либо legacy `SUPABASE_SERVICE_ROLE_KEY`. Сам секретный ключ не копируй в чат, GitHub или `assets/config.js`. В актуальном проекте ключи `SUPABASE_SECRET_KEYS` выдаются платформой автоматически; вручную добавлять их в Secrets не нужно.

После обновления файлов Edge Function из этого архива повторно разверни её командой `npx supabase functions deploy peach-chat`. Сам SQL-фикс действует сразу и не требует перезапуска Edge Function.

---

## 2. Выбрать бесплатного LLM-провайдера

Для запуска нужен ровно один API-ключ. **Рекомендую начать с OpenRouter**: он умеет автоматически выбирать доступную бесплатную текстовую модель. Groq и Gemini оставлены как альтернативы.

У бесплатных планов нет гарантии бесперебойной работы: действуют лимиты, модели могут становиться недоступными, квоты и список моделей меняются. Точные значения проверяй в кабинете выбранного поставщика.

### Вариант A — OpenRouter (рекомендуемый старт)

- Регистрация и API-ключ: [OpenRouter API Keys](https://openrouter.ai/keys).
- В качестве модели используется `openrouter/free`, которая выбирает подходящую модель из доступных бесплатных.
- По текущим условиям OpenRouter бесплатные варианты ограничены до 20 запросов в минуту и 50 запросов в день на аккаунт; неуспешные вызовы тоже могут учитываться в дневной квоте.
- Подходит для быстрого старта, когда не хочется вручную выбирать модель.

Команды:

```bash
npx supabase secrets set LLM_PROVIDER=openrouter
npx supabase secrets set OPENROUTER_API_KEY=ВАШ_КЛЮЧ
npx supabase secrets set OPENROUTER_MODEL=openrouter/free
```

Список бесплатных моделей и лимиты: [OpenRouter Free Models](https://openrouter.ai/collections/free-models/), [Free Router](https://openrouter.ai/openrouter/free).

### Вариант B — Groq

- Создай API-ключ: [Groq Console](https://console.groq.com/keys).
- API совместим с форматом OpenAI Chat Completions.
- Для начала в проекте выставлена модель `openai/gpt-oss-20b`.
- Для `openai/gpt-oss-20b` опубликованный бесплатный лимит сейчас — 30 запросов в минуту, 1 000 в день, 8 000 токенов в минуту и 200 000 токенов в день. Значения могут отличаться по модели и организации; актуальные RPM/TPM/RPD/TPD отображаются в разделе Limits консоли Groq.

Команды:

```bash
npx supabase secrets set LLM_PROVIDER=groq
npx supabase secrets set GROQ_API_KEY=ВАШ_КЛЮЧ
npx supabase secrets set GROQ_MODEL=openai/gpt-oss-20b
```

Документация: [Groq Models](https://console.groq.com/docs/models), [Groq Rate Limits](https://console.groq.com/docs/rate-limits), [Groq Quickstart](https://console.groq.com/docs/quickstart).

### Вариант C — Google Gemini

- Создай ключ: [Google AI Studio API Keys](https://aistudio.google.com/apikey).
- Текущая конфигурация проекта использует `gemini-3.5-flash-lite` — модель с бесплатным уровнем для текста.
- На бесплатном уровне Google указывает, что содержимое запросов может использоваться для улучшения продуктов. Не отправляй личные, платёжные, рабочие или иные чувствительные данные.

Команды:

```bash
npx supabase secrets set LLM_PROVIDER=gemini
npx supabase secrets set GEMINI_API_KEY=ВАШ_КЛЮЧ
npx supabase secrets set GEMINI_MODEL=gemini-3.5-flash-lite
```

Актуальная информация: [Gemini API Pricing](https://ai.google.dev/gemini-api/docs/pricing), [Model Versions & Lifecycle](https://docs.cloud.google.com/gemini/platform/models/model-versions).

### Переключение провайдера

Поменяй `LLM_PROVIDER` и задай ключ/модель выбранного поставщика. Повторно деплоить функцию при простой смене значения секрета не нужно — Supabase применяет новые secrets к функциям. Чтобы убедиться, что выбранная модель доступна именно твоему аккаунту, проверь лимиты и статус модели в кабинете провайдера.

Не добавляй ключи провайдеров в `.env`, который попадёт в Git. Для этого проекта безопаснее задавать их командами `npx supabase secrets set ...` или через **Supabase Dashboard → Edge Functions → Secrets**.

## 3. Развернуть Edge Function

Установи Node.js и Supabase CLI. Из корня репозитория выполни:

```bash
npx supabase login
npx supabase link --project-ref ВАШ_PROJECT_REF
npx supabase functions deploy peach-chat
```

В `supabase/config.toml` для функции включён `verify_jwt = true`. Кроме проверки на шлюзе, функция отдельно проверяет токен через Supabase Auth. В Edge Runtime Supabase автоматически предоставляет `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEYS` и `SUPABASE_SECRET_KEYS` (в legacy-проектах также могут быть доступны старые переменные). Не добавляй эти системные ключи вручную.

Опционально можно задать адрес сайта для заголовка OpenRouter:

```bash
npx supabase secrets set PUBLIC_SITE_URL=https://ВАШ_АККАУНТ.github.io/ВАШ_РЕПОЗИТОРИЙ/
```

## 4. Опубликовать отдельный GitHub-репозиторий

1. Создай новый репозиторий, например `peach-mizulina-chat`.
2. Загрузи **содержимое** этой папки в корень репозитория: `index.html`, `assets/`, `supabase/`, `.nojekyll`, `README.md`.
3. Открой **Settings → Pages**.
4. В разделе Build and deployment выбери **Deploy from a branch**, ветку `main`, папку `/(root)`, затем Save.
5. Дождись публикации и открой URL Pages.

Сборка не требуется: GitHub Pages отдаёт статические файлы. Supabase остаётся облачным backend.

## 5. Проверить работу

1. Открой опубликованную страницу. Если увидишь сообщение о незаполненной конфигурации, проверь `assets/config.js`.
2. Отправь `Привет, Персик!`.
3. В Supabase → **Authentication → Users** должна появиться анонимная запись.
4. В **Table Editor → peach_chat_messages** должны появиться две записи: `user` и `assistant`.
5. Открой чат в другом браузере или приватном окне — там будет другая анонимная сессия и отдельная история.
6. Проверь кнопку корзины: она очищает только сообщения текущей сессии.
7. Отправь более пяти сообщений за минуту — функция должна вернуть ограничение `429`.

## Ограничения и важные нюансы

- Анонимная сессия привязана к браузерному хранилищу. После очистки данных сайта или перехода на другое устройство история не переносится и восстановить такую сессию нельзя.
- Серверный лимит — 5 сообщений за 60 секунд на одну Supabase-сессию. Это защита от обычного спама, но не полноценная антибот-система: посетитель может создать новую анонимную сессию. Для публичного проекта с большим трафиком добавь CAPTCHA через поддерживаемого Supabase поставщика, например hCaptcha, и/или дополнительную защиту на сервере.
- У OpenRouter, Groq и Gemini собственные лимиты и политика обработки запросов. У бесплатного Gemini API содержимое запросов может использоваться для улучшения сервисов Google. Не отправляй в чат пароли, адреса, платёжные данные и другую чувствительную информацию.
- Если LLM временно недоступна, пользовательское сообщение сохраняется в истории, а интерфейс показывает понятную ошибку. Ответы не потоковые: Персик сначала показывает индикатор печати, затем выводит сообщение целиком.
- История загружается порциями по последним 80 сообщениям; модели передаются до 14 последних сохранённых сообщений плюс текущий вопрос.
- В текущем варианте нет входа по email и синхронизации диалогов между устройствами. Это анонимный личный чат.

## Структура репозитория

```text
.
├── index.html
├── README.md
├── .nojekyll
├── .gitignore
├── assets/
│   ├── app.js
│   ├── config.js
│   ├── favicon.svg
│   └── styles.css
└── supabase/
    ├── config.toml
    ├── migrations/
    │   └── 001_peach_chat.sql
    └── functions/
        └── peach-chat/
            └── index.ts
```

## Полезные официальные ссылки

- [Supabase Anonymous Sign-Ins](https://supabase.com/docs/guides/auth/auth-anonymous)
- [Supabase Edge Function Secrets](https://supabase.com/docs/guides/functions/secrets)
- [Supabase Edge Function Security](https://supabase.com/docs/guides/functions/auth)
- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
