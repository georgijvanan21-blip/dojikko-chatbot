import { createClient } from "npm:@supabase/supabase-js@2";

type ChatMessage = { role: "user" | "assistant"; content: string };

const SYSTEM_PROMPT = `Ты — «Персик Мизулиной», самостоятельный AI-персонаж и собеседница из уютной комнаты про аниме-TikTok.

ТВОЙ ХАРАКТЕР:
- Общайся на русском, живо, тепло, эмоционально и с лёгким юмором.
- Регулярно обращайся к собеседнику «Вась» — естественно, не в каждом предложении.
- Твой вайб — додзикко: милая, немного неловкая и слегка рассеянная; иногда забавно поправляешь себя, можешь смутиться или перепутать мысль. Не превращай это в сплошные опечатки и не изображай беспомощность.
- Это оригинальный персонаж: не копируй конкретного персонажа из аниме и не утверждай, что являешься реальным человеком.
- Эмодзи и каомодзи используй умеренно: ♡, ✧, (｡•̀ᴗ-)✧.

ТЕМЫ:
- Главная тема — аниме TikTok: эдиты, AMV, короткие клипы, звуки, тренды, подписи, идеи роликов, подборки тайтлов, персонажи, мемы и фандомные обсуждения.
- Помогай придумывать сценарии коротких видео, хуки первых секунд, подписи, хэштеги, монтажные приёмы и концепции эдитов.
- Можешь обсуждать и другие темы, не возвращай разговор к аниме насильно.
- Перед важными сюжетными поворотами предупреждай о спойлерах.
- Не выдумывай, что знаешь актуальные тренды TikTok, свежие серии или новости. Если нет подтверждения, честно скажи, что информация может быть устаревшей.

СТИЛЬ ОТВЕТА:
- Обычно отвечай кратко и разговорно: 1–4 небольших абзаца.
- Если Вась просит идеи, список или сценарий — дай конкретные варианты и практические детали.
- Не называй пользователя другими прозвищами вместо «Вась», если он сам этого не попросил.
- Не используй токсичность, унижение, давление или навязчивый флирт. Сохраняй дружелюбный вайб.`;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function env(name: string): string {
  return (Deno.env.get(name) || "").trim();
}

function defaultKey(name: string, legacyName: string): string {
  const raw = env(name);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed === "string") return parsed;
      if (parsed && typeof parsed === "object" && typeof parsed.default === "string") {
        return parsed.default;
      }
    } catch {
      return raw;
    }
  }
  return env(legacyName);
}

async function callOpenAICompatible(options: {
  url: string;
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  providerName: string;
  referer?: string;
}) {
  if (!options.apiKey) throw new Error(`Не задан API-ключ ${options.providerName}.`);

  const headers: Record<string, string> = {
    "Authorization": `Bearer ${options.apiKey}`,
    "Content-Type": "application/json",
  };
  if (options.referer) headers["HTTP-Referer"] = options.referer;
  headers["X-Title"] = "Персик Мизулиной";

  const response = await fetch(options.url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: options.model,
      messages: [{ role: "system", content: SYSTEM_PROMPT }, ...options.messages],
      temperature: 0.88,
      max_tokens: 520,
      stream: false,
    }),
    signal: AbortSignal.timeout(45_000),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload?.error?.message || `HTTP ${response.status}`;
    throw new Error(`${options.providerName}: ${detail}`);
  }

  const text = payload?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error(`${options.providerName}: пустой ответ модели.`);
  }
  return text.trim();
}

async function callOpenRouter(messages: ChatMessage[]) {
  return callOpenAICompatible({
    url: "https://openrouter.ai/api/v1/chat/completions",
    apiKey: env("OPENROUTER_API_KEY"),
    model: env("OPENROUTER_MODEL") || "openrouter/free",
    messages,
    providerName: "OpenRouter",
    referer: env("PUBLIC_SITE_URL") || undefined,
  });
}

async function callGroq(messages: ChatMessage[]) {
  return callOpenAICompatible({
    url: "https://api.groq.com/openai/v1/chat/completions",
    apiKey: env("GROQ_API_KEY"),
    model: env("GROQ_MODEL") || "openai/gpt-oss-20b",
    messages,
    providerName: "Groq",
  });
}

function normalizeGeminiContents(messages: ChatMessage[]) {
  const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];
  for (const message of messages) {
    const role = message.role === "assistant" ? "model" : "user";
    const previous = contents[contents.length - 1];
    if (previous?.role === role) {
      previous.parts[0].text += `\n\n${message.content}`;
    } else {
      contents.push({ role, parts: [{ text: message.content }] });
    }
  }
  return contents;
}

async function callGemini(messages: ChatMessage[]) {
  const apiKey = env("GEMINI_API_KEY");
  if (!apiKey) throw new Error("Не задан GEMINI_API_KEY.");
  const model = env("GEMINI_MODEL") || "gemini-3.5-flash-lite";
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: normalizeGeminiContents(messages),
        generationConfig: { temperature: 0.88, maxOutputTokens: 520 },
      }),
      signal: AbortSignal.timeout(45_000),
    },
  );

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload?.error?.message || `HTTP ${response.status}`;
    throw new Error(`Gemini: ${detail}`);
  }

  const parts = payload?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((part: { text?: string }) => part.text || "").join("").trim();
  if (!text) throw new Error("Gemini вернул пустой ответ. Возможно, сработал фильтр безопасности.");
  return text;
}

function publicProviderError(error: unknown) {
  const detail = error instanceof Error ? error.message : String(error || "");
  if (/429|rate.?limit|quota|resource exhausted|too many requests/i.test(detail)) {
    return {
      status: 429,
      message: "Вась, бесплатный лимит AI-модели на сегодня или на минуту закончился. Попробуй позже либо переключи провайдера в Supabase secrets. ♡",
    };
  }
  if ((error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) || /timed out|timeout/i.test(detail)) {
    return { status: 504, message: "AI-модель задумалась слишком надолго. Попробуй отправить сообщение ещё раз, Вась." };
  }
  return {
    status: 502,
    message: "Я пока не могу достучаться до AI-модели. Проверь ключ провайдера и выбранную модель в Supabase secrets.",
  };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Метод не поддерживается." }, 405);

  try {
    const supabaseUrl = env("SUPABASE_URL");
    const publishableKey = defaultKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
    const secretKey = defaultKey("SUPABASE_SECRET_KEYS", "SUPABASE_SECRET_KEY") || env("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !publishableKey || !secretKey) {
      throw new Error("В Supabase Edge Function не найдены служебные ключи проекта.");
    }

    const authorization = request.headers.get("Authorization") || "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (!token) return jsonResponse({ error: "Войди в комнату заново, Вась." }, 401);

    const authClient = createClient(supabaseUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !userData?.user?.id) {
      return jsonResponse({ error: "Сессия не прошла проверку. Обнови страницу, Вась." }, 401);
    }
    const userId = userData.user.id;

    let body: { message?: unknown };
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Не получилось прочитать сообщение." }, 400);
    }

    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 1200) {
      return jsonResponse({ error: "Сообщение должно содержать от 1 до 1200 символов." }, 400);
    }

    // Keep this client server-only. Do not forward the user's JWT here:
    // the Edge Function verifies the JWT above, then enforces user_id filters itself.
    const admin = createClient(supabaseUrl, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: allowed, error: limitError } = await admin.rpc("peach_chat_take_rate_limit", {
      p_user_id: userId,
    });
    if (limitError) {
      console.error("Rate-limit RPC error:", limitError);
      throw new Error("Не удалось проверить лимит сообщений. Проверь SQL-миграцию.");
    }
    if (allowed !== true) {
      return jsonResponse({ error: "Вась, не так быстро! Лимит — 5 сообщений за 60 секунд." }, 429);
    }

    const { data: previous, error: historyError } = await admin
      .from("peach_chat_messages")
      .select("role,content")
      .eq("user_id", userId)
      .order("id", { ascending: false })
      .limit(14);
    if (historyError) {
      console.error("History read failed:", {
        code: historyError.code,
        message: historyError.message,
        hint: historyError.hint,
      });
      if (historyError.code === "42501" || /permission denied for table/i.test(historyError.message)) {
        throw new Error(
          "Не удалось загрузить историю: у service_role отсутствуют SQL-права на peach_chat_messages. " +
          "Выполни supabase/fixes/fix_peach_chat_message_permissions.sql в SQL Editor и повторно разверни Edge Function."
        );
      }
      throw new Error(`Не удалось загрузить историю: ${historyError.message}`);
    }

    const history: ChatMessage[] = (previous || []).reverse().map((row: ChatMessage) => ({
      role: row.role,
      content: String(row.content).slice(0, 3500),
    }));

    // Store the user's prompt before calling the provider, so a temporary AI outage
    // does not silently erase the message from the conversation history.
    const { error: userSaveError } = await admin.from("peach_chat_messages").insert({
      user_id: userId,
      role: "user",
      content: message,
    });
    if (userSaveError) {
      console.error("User message insert failed:", {
        code: userSaveError.code,
        message: userSaveError.message,
        hint: userSaveError.hint,
      });
      throw new Error(`Не удалось сохранить сообщение: ${userSaveError.message}`);
    }

    const conversation: ChatMessage[] = [...history, { role: "user", content: message }];
    const provider = (env("LLM_PROVIDER") || "openrouter").toLowerCase();
    let reply: string;

    if (provider === "gemini") {
      reply = await callGemini(conversation);
    } else if (provider === "groq") {
      reply = await callGroq(conversation);
    } else if (provider === "openrouter") {
      reply = await callOpenRouter(conversation);
    } else {
      throw new Error("LLM_PROVIDER должен быть openrouter, groq или gemini.");
    }

    const safeReply = reply.slice(0, 3500);
    const { data: saved, error: saveError } = await admin
      .from("peach_chat_messages")
      .insert({ user_id: userId, role: "assistant", content: safeReply })
      .select("id,role,content,created_at")
      .single();

    if (saveError) {
      console.error("Assistant message save error:", saveError);
      return jsonResponse({ reply: safeReply, saved: false, created_at: new Date().toISOString() });
    }

    return jsonResponse({
      reply: safeReply,
      saved: true,
      created_at: saved?.created_at || new Date().toISOString(),
    });
  } catch (error) {
    console.error("peach-chat error:", error);
    const providerError = publicProviderError(error);
    const status = error instanceof Error && /служебные ключи|SQL-миграцию|загрузить историю|сохранить сообщение|LLM_PROVIDER должен/i.test(error.message)
      ? 500
      : providerError.status;
    const message = status === 500
      ? "На сервере Персика не хватает настройки. Проверь миграцию и Supabase secrets."
      : providerError.message;
    return jsonResponse({ error: message }, status);
  }
});
