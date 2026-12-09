# Персик Мизулиной 🍑♡

Отдельный статический чат-компаньон на GitHub Pages + Supabase. Тематика — аниме TikTok, эдиты, AMV, тайтлы, персонажи, фандомные обсуждения и мемы. Персонаж общается по-русски, с лёгким вайбом додзикко, и регулярно обращается к собеседнику «Вась».

Оформление: jirai-kei / dark girly — чёрно-сливовая основа, пудрово-розовые акценты, банты, сердечки, декоративные рамки и кружево в деталях.

## Архитектура

- **GitHub Pages** — `index.html`, CSS и браузерный JavaScript. Сборка не нужна.
- **Supabase Auth** — анонимная сессия посетителя.
- **Supabase Database** — история диалога в `public.peach_chat_messages`, доступная только владельцу сессии.
- **Supabase Edge Function** — проверяет сессию и лимит, вызывает LLM, сохраняет пару сообщений. Ключ провайдера хранится в секретах Supabase.
- **RLS** — браузер может читать и удалять только свою историю; добавление сообщений выполняет только Edge Function с серверным ключом.

API-ключ OpenRouter/Gemini никогда не попадает в GitHub Pages или браузер. В `assets/config.js` находятся только URL Supabase и publishable key — они предназначены для клиентского приложения при включённом RLS.

## 1. Подключить Supabase

Можно использовать отдельный Supabase-проект или тот же проект, что и у исходного сайта. Миграция создаёт собственные таблицы с префиксом `peach_chat_` и не меняет таблицы существующего сайта.

1. Открой Supabase → **Authentication → Sign In / Providers**.
2. Включи **Anonymous Sign-Ins**.
3. Открой **SQL Editor → New query**.
4. Выполни целиком `supabase/migrations/001_peach_chat.sql`.
5. В **Project Settings → API** скопируй Project URL и Publishable key.
6. В `assets/config.js` замени заглушки:

```js
window.PEACH_CONFIG = {
  SUPABASE_URL: 'https://ВАШ_PROJECT_REF.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_ВАШ_КЛЮЧ'
};
```

Если в проекте остался legacy `anon` key, его тоже можно использовать как публичный ключ. **Нельзя** вставлять `service_role`, `sb_secret_...`, ключ LLM или пароль базы данных в `assets/config.js`.

## 2. Выбрать бесплатного LLM-провайдера

### Рекомендуемый старт: OpenRouter Free Models Router

1. Создай API key на [OpenRouter](https://openrouter.ai/keys).
2. Оставь модель `openrouter/free`: она автоматически выбирает доступную бесплатную модель.
3. В терминале после установки Supabase CLI выполни:

```bash
supabase login
supabase link --project-ref ВАШ_PROJECT_REF
supabase secrets set OPENROUTER_API_KEY=ВАШ_OPENROUTER_KEY
supabase secrets set OPENROUTER_MODEL=openrouter/free
supabase secrets set LLM_PROVIDER=openrouter
supabase functions deploy peach-chat
```

У бесплатных моделей есть ограничения по запросам и доступности; бесплатные варианты OpenRouter обычно ограничены по частоте и дневному объёму. Пул моделей меняется, поэтому конкретная модель в ответе может отличаться. Смотри актуальные условия: [OpenRouter Free Models](https://openrouter.ai/collections/free-models/) и [Free Router](https://openrouter.ai/openrouter/free).

### Альтернатива: Google Gemini API

Gemini API предлагает бесплатный уровень для некоторых моделей, с отдельными квотами и ограничениями. Для бесплатного уровня Google может использовать отправленные запросы для улучшения продуктов — проверь условия обработки данных перед публичным запуском.

1. Создай ключ в [Google AI Studio](https://aistudio.google.com/apikey).
2. Установи секреты:

```bash
supabase secrets set GEMINI_API_KEY=ВАШ_GEMINI_KEY
supabase secrets set GEMINI_MODEL=gemini-2.5-flash
supabase secrets set LLM_PROVIDER=gemini
supabase functions deploy peach-chat
```

Актуальная доступность моделей, цены и квоты: [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing).

В каждый момент времени используется один провайдер, заданный `LLM_PROVIDER`. Сменить его можно через Supabase secrets и повторный deploy функции. В `index.ts` есть оба адаптера.

## 3. Развернуть Edge Function

Нужен [Supabase CLI](https://supabase.com/docs/guides/cli). Из корня репозитория:

```bash
supabase login
supabase link --project-ref ВАШ_PROJECT_REF
supabase functions deploy peach-chat
```

В `supabase/config.toml` для функции включён `verify_jwt = true`. Она дополнительно проверяет токен пользователя через Supabase Auth. Supabase Edge Runtime предоставляет функции секретные ключи проекта через переменные `SUPABASE_PUBLISHABLE_KEYS` и `SUPABASE_SECRET_KEYS` (в старых проектах доступны legacy-переменные). Не добавляй service/secret key вручную в код или GitHub.

## 4. Опубликовать на GitHub Pages

1. Создай отдельный GitHub-репозиторий, например `peach-mizulina-chat`.
2. Загрузи **содержимое** этого проекта в корень репозитория: `index.html`, `assets/`, `supabase/` и `README.md`.
3. Открой **Settings → Pages**.
4. Выбери **Deploy from a branch**, ветку `main`, папку `/(root)`, затем Save.
5. Открой опубликованный URL GitHub Pages.

Подход такой же, как у исходного сайта: статические файлы публикуются из корня ветки, а облачная логика выполняется в Supabase.

## 5. Быстрая проверка

- В браузере открой сайт и отправь `Привет, Персик!`.
- В Supabase → Authentication → Users должна появиться анонимная запись.
- В Table Editor → `peach_chat_messages` должны появиться две записи: `user` и `assistant`.
- Попробуй открыть историю в приватном окне: там будет отдельная анонимная сессия и отдельная история.
- Попробуй отправить более пяти сообщений за минуту: Edge Function должна вернуть HTTP 429.

## Ограничения и настройки

- Лимит проекта: 5 запросов в минуту на одну анонимную Supabase-сессию. Это защита от случайного спама, а не полноценная антибот-система: пользователь может создать новую анонимную сессию.
- В LLM отправляются новое сообщение и до 14 последних сообщений текущей сессии.
- История не публичная; её читает владелец сессии и серверная Edge Function.
- Кнопка с корзиной удаляет историю текущего пользователя.
- Ответы сейчас не потоковые: Персик показывает индикатор печати и выводит текст целиком.
- Бесплатные модели могут временно быть недоступны, отвечать медленнее или иметь меняющиеся лимиты.
- В бесплатном тарифе AI-провайдера могут применяться условия хранения и использования запросов. Не отправляй пароли, адреса, платёжные данные и другую чувствительную информацию.

## Структура

```text
.
├── index.html
├── README.md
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
