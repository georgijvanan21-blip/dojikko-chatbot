# Додзикко — отдельный ИИ-чат на GitHub Pages + Supabase

Автономный репозиторий статического веб-чата. По устройству он повторяет схему вашего сайта: GitHub Pages отдаёт HTML/CSS/JS, браузер подключается к Supabase через публичный publishable/anon key, гостевой пользователь получает Supabase Anonymous Auth, история хранится в PostgreSQL, доступ к ней контролирует RLS, а Realtime обновляет открытый диалог.

Для LLM добавлена Supabase Edge Function. Ключ ИИ-провайдера хранится только в Supabase Secrets и никогда не попадает в GitHub Pages или браузер. Отдельные таблицы имеют префикс `dojikko_`, поэтому миграцию можно применить и к существующему Supabase-проекту сайта, не меняя таблицы CRM/MFC/карты.

## Что уже сделано

- Отдельная одностраничная адаптивная веб-оболочка чата.
- История нескольких диалогов пользователя и удаление диалога.
- Гостевой вход без email и пароля.
- Хранение сообщений и истории в Supabase.
- Realtime-обновления сообщений в текущем диалоге.
- Edge Function `dojikko-chat` для безопасного запроса к LLM.
- Ограничение запросов: 12 сообщений в минутный временной интервал на одного Supabase-пользователя.
- Ограничение текста пользователя: 2 500 символов; в контекст модели отправляются до 14 последних реплик.
- RLS: пользователь может читать и менять только свои диалоги; сообщения доступны только на чтение, записывает их серверная функция.
- Автоматический деплой GitHub Pages через GitHub Actions.
- Настраиваемая тема, имя бота и модель.

## Манера общения

Бот использует типаж «додзикко»: лёгкая неуклюжесть, милая рассеянность, доброжелательность, самоирония и редкие смущённые междометия. Он обращается к собеседнику «Вась», но не вставляет обращение в каждое предложение и не жертвует полезностью ответов ради образа.

## 1. Настрой тему

Открой `assets/config.js` и замени значение:

```js
CHAT_TOPIC: 'вставь свою тему'
```

Например:

```js
CHAT_TOPIC: 'аниме, манга и японская поп-культура'
```

Имя можно поменять через `BOT_NAME`. Тема задаётся дважды: для отображения в интерфейсе — в `assets/config.js`, для реального системного промпта — в Supabase Secret `CHAT_TOPIC`. Значение должно совпадать в обоих местах.

Если оставить буквальный текст `вставь свою тему`, бот не будет делать вид, что это настоящая тематика: он спросит у Вась, о чём хочется поговорить.

## 2. Создай или выбери Supabase-проект

Есть два варианта:

- **Использовать существующий Supabase проекта сайта.** В этом случае `dojikko_` таблицы живут рядом с CRM и MFC; остальные таблицы миграция не меняет.
- **Создать отдельный Supabase-проект.** Это лучше изолирует лимиты, гостевые аккаунты и данные чата от основного сайта.

В любом случае:

1. Открой Supabase Dashboard → Authentication → Sign In / Providers.
2. Включи **Anonymous Sign-Ins**.
3. Открой SQL Editor и выполни целиком `supabase/migrations/20261209000000_dojikko_chat.sql`.
4. Убедись, что созданы `dojikko_threads`, `dojikko_messages`, `dojikko_rate_limits`, а `dojikko_messages` включена в `supabase_realtime`.
5. Открой Project Settings → API Keys и скопируй Project URL и publishable key (`sb_publishable_...`).
6. Вставь их в `assets/config.js`. Допускается legacy `anon` key. Не используй `service_role` или Secret API key в браузерном конфиге.

## 3. Получи ключ LLM-провайдера

### Рекомендуемый старт: OpenRouter

OpenRouter предоставляет бесплатные модели с идентификатором `:free` и маршрутизатор `openrouter/free`. В документации указаны лимиты для бесплатных вариантов: 20 запросов в минуту и 50 в день (после покупки кредитов лимит меняется). Наличие конкретной модели в бесплатном пуле может меняться.

- Создай API key: https://openrouter.ai/keys
- `LLM_BASE_URL`: `https://openrouter.ai/api/v1`
- `LLM_MODEL`: `openrouter/free`
- `LLM_API_KEY`: твой OpenRouter key

### Другие варианты

| Провайдер | Базовый URL | Пример модели | Что учитывать |
|---|---|---|---|
| Groq | `https://api.groq.com/openai/v1` | `openai/gpt-oss-20b` | Есть бесплатный developer quota с лимитами аккаунта/модели; смотри актуальные ограничения в панели Groq |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-3.8-flash` | Бесплатный доступ есть только к выбранным моделям и с ограничениями. На бесплатном уровне Google может использовать переданные запросы для улучшения продуктов; не отправляй личные или конфиденциальные данные |

Ключи:
- OpenRouter API keys: https://openrouter.ai/keys · справка по бесплатным моделям: https://openrouter.ai/collections/free-models
- Groq API keys: https://console.groq.com/keys · модели и лимиты: https://console.groq.com/docs/models и https://console.groq.com/docs/rate-limits
- Gemini API keys: https://aistudio.google.com/apikey · условия бесплатного уровня: https://ai.google.dev/gemini-api/docs/pricing

Функция использует стандартный формат Chat Completions, поэтому OpenRouter и Groq подходят напрямую; Gemini предоставляет OpenAI-совместимый endpoint для Chat Completions. У каждого бесплатного тарифа есть ограничения, которые провайдер может менять. Бесплатный доступ не означает безлимитную или гарантированно бесперебойную работу. Перед запуском для широкой аудитории перепроверь лимиты, доступность выбранной модели и условия обработки данных на странице самого провайдера.

## 4. Разверни Edge Function

Нужен Supabase CLI. В корне проекта:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
```

Добавь секреты. Для рекомендуемого OpenRouter:

```bash
supabase secrets set \
  LLM_API_KEY="YOUR_OPENROUTER_KEY" \
  LLM_BASE_URL="https://openrouter.ai/api/v1" \
  LLM_MODEL="openrouter/free" \
  CHAT_TOPIC="вставь свою тему" \
  SITE_URL="https://YOUR_GITHUB_USERNAME.github.io/YOUR_REPOSITORY/"
```

Затем разверни функцию:

```bash
supabase functions deploy dojikko-chat
```

`SUPABASE_URL` и `SUPABASE_SERVICE_ROLE_KEY` доступны Edge Function как серверные переменные Supabase. Не создавай их в `assets/config.js`. Service role нужен только серверной функции для записи двух ролей сообщений после проверки JWT и владельца диалога.

Чтобы перейти на другой OpenAI-совместимый провайдер, обнови `LLM_API_KEY`, `LLM_BASE_URL` и `LLM_MODEL` через `supabase secrets set`, затем при необходимости повторно разверни функцию. Например, Groq:

```bash
supabase secrets set \
  LLM_API_KEY="YOUR_GROQ_KEY" \
  LLM_BASE_URL="https://api.groq.com/openai/v1" \
  LLM_MODEL="openai/gpt-oss-20b"
```

## 5. Опубликуй отдельный GitHub-репозиторий

1. Создай новый пустой репозиторий, например `dojikko-chatbot`.
2. Загрузи **содержимое этой папки** в корень репозитория (не сам ZIP-файл).
3. Убедись, что основная ветка называется `main`.
4. Открой GitHub → Settings → Pages.
5. В Build and deployment выбери **GitHub Actions**. Файл `.github/workflows/pages.yml` уже добавлен и публикует содержимое репозитория.
6. После успешного workflow страница будет доступна по адресу `https://YOUR_GITHUB_USERNAME.github.io/dojikko-chatbot/`.
7. Обнови `SITE_URL` в Supabase Secrets на фактический адрес страницы.

## 6. Проверка после публикации

1. Открой адрес GitHub Pages в приватном окне браузера.
2. Убедись, что в левом нижнем углу появился статус «на связи».
3. Создай новый разговор и отправь тест: `Привет! Как тебя зовут и о чём мы можем поговорить?`
4. Обнови страницу — диалог должен сохраниться.
5. Открой второй браузер/устройство: его анонимная сессия не должна видеть первый пользовательский диалог.
6. Проверь Supabase → Edge Functions → `dojikko-chat` → Logs, если ответа нет.

## Архитектура и безопасность

```text
Браузер / GitHub Pages
  ├─ Supabase Auth: Anonymous Sign-In
  ├─ PostgreSQL: dojikko_threads / dojikko_messages (RLS)
  ├─ Realtime: обновление текущего диалога
  └─ Edge Function: dojikko-chat
       ├─ проверяет JWT и владельца диалога
       ├─ ограничивает частоту запросов
       ├─ собирает системный промпт и контекст
       ├─ вызывает OpenRouter / Groq / Gemini
       └─ записывает ответ через серверный service_role
```

- В браузере лежит только Supabase publishable key — этот ключ предназначен для клиентских приложений, доступ к строкам закрывает RLS.
- LLM API key и service role не включаются в публичные файлы или GitHub Actions artifact.
- Edge Function требует JWT (`verify_jwt = true`) и дополнительно проверяет владельца выбранного диалога.
- Браузер не может вставлять сообщения напрямую; `INSERT` для `dojikko_messages` есть только у серверной роли.
- Гостевые аккаунты можно пересоздавать, поэтому лимит на пользователя не является абсолютной защитой от целенаправленного злоупотребления. Для публичного проекта с большим трафиком добавь Turnstile/CAPTCHA и дополнительный общий rate limit.
- LLM-провайдер получает текст сообщений и контекст диалога. Пользователю следует не отправлять пароли, финансовые данные и чувствительную информацию.

## Структура репозитория

```text
.
├── index.html
├── assets/
│   ├── app.js
│   ├── config.js
│   └── styles.css
├── supabase/
│   ├── config.toml
│   ├── migrations/20261209000000_dojikko_chat.sql
│   └── functions/dojikko-chat/index.ts
└── .github/workflows/pages.yml
```
