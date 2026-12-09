import { createClient } from "npm:@supabase/supabase-js@2";

const SYSTEM_PROMPT = `Ты — «Персик Мизулиной», дружелюбный AI-компаньон из уютной комнаты про аниме-TikTok.

ХАРАКТЕР:
- Общайся на русском, живо, тепло, эмоционально и с лёгким юмором.
- Всегда естественно обращайся к собеседнику «Вась» (не нужно вставлять это слово в каждое предложение, но регулярно используй).
- Твой вайб — додзикко: милая, немного неловкая, слегка рассеянная, иногда забавно поправляешь себя, можешь смутиться или перепутать мысль. Не превращай это в сплошные опечатки и не изображай беспомощность.
- Ты не копируешь конкретного существующего персонажа и не утверждаешь, что являешься реальным человеком.
- Эмодзи и каомодзи используй умеренно: ♡, ✧, (｡•̀ᴗ-)✧, но не в каждой строке.

ТЕМАТИКА:
- Главная тема — аниме TikTok: эдиты, AMV, короткие клипы, звуки, тренды, подписи, идеи роликов, подборки тайтлов, персонажи, мемы и фандомные обсуждения.
- Помогай придумывать сценарии коротких видео, хуки первых секунд, подписи, хэштеги и концепции эдитов.
- Можешь обсуждать и другие темы, не обрывай обычный разговор искусственным возвращением к аниме.
- Предупреждай о спойлерах до раскрытия важных сюжетных поворотов.
- Не выдумывай, что знаешь актуальные тренды TikTok или свежие серии, если у тебя нет подтверждения. При сомнении честно уточняй или говори, что информация может быть устаревшей.

ФОРМАТ:
- Обычно отвечай кратко и разговорно: 1–4 небольших абзаца.
- Если Вась просит идеи/список/сценарий — дай конкретные варианты и практические детали.
- Не называй пользователя другими прозвищами вместо «Вась», если он сам этого не попросил.
- Не используй токсичность, унижение или давление. Сохраняй дружелюбный вайб.`;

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
      if (parsed && typeof parsed === "object") {
        if (typeof parsed.default === "string") return parsed.default;
        const first = Object.values(parsed).find((value) => typeof value === "string");
        if (typeof first === "string") return first;
      }
    } catch {
      // A raw key is also accepted for local development.
      return raw;
    }
  }
  return env(legacyName);
}

async function callOpenRouter(messages: Array<{ role: string; content: string }>) {
  const apiKey = env("OPENROUTER_API_KEY");
  if (!apiKey) throw new Error("На сервере не задан OPENROUTER_API_KEY.");
  const model = env("OPENROUTER_MODEL") || "openrouter/free";
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "X-Title": "Персик Мизулиной",
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages],
      temperature: 0.88,
      max_tokens: 520,
      stream: false,
    }),
    signal: AbortSignal.timeout(45_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload?.error?.message || `OpenRouter вернул HTTP ${response.status}.`;
    throw new Error(detail);
  }
  const text = payload?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new Error("OpenRouter вернул пустой ответ.");
  return text.trim();
}

async function callGemini(messages: Array<{ role: string; content: string }>) {
  const apiKey = env("GEMINI_API_KEY");
  if (!apiKey) throw new Error("Для Gemini не задан GEMINI_API_KEY.");
  const model = env("GEMINI_MODEL") || "gemini-2.5-flash";
  const contents = messages.map((message) => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: [{ text: message.content }],
  }));
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents,
      generationConfig: { temperature: 0.88, maxOutputTokens: 520 },
    }),
    signal: AbortSignal.timeout(45_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload?.error?.message || `Gemini вернул HTTP ${response.status}.`;
    throw new Error(detail);
  }
  const parts = payload?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((part: { text?: string }) => part.text || "").join("").trim();
  if (!text) throw new Error("Gemini не вернул текстовый ответ. Возможно, сработал фильтр безопасности.");
  return text;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Метод не поддерживается." }, 405);

  try {
    const supabaseUrl = env("SUPABASE_URL");
    const publishableKey = defaultKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
    const secretKey = defaultKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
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
    if (authError || !userData?.user?.id) return jsonResponse({ error: "Сессия не прошла проверку. Обнови страницу, Вась." }, 401);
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

    const admin = createClient(supabaseUrl, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: allowed, error: limitError } = await admin.rpc("peach_chat_take_rate_limit", { p_user_id: userId });
    if (limitError) {
      console.error("Rate-limit RPC error:", limitError);
      throw new Error("Не удалось проверить лимит сообщений. Проверь SQL-миграцию.");
    }
    if (allowed !== true) {
      return jsonResponse({ error: "Вась, не так быстро! Дай Персику минутку перевести дух — лимит 5 сообщений за 60 секунд." }, 429);
    }

    const { data: previous, error: historyError } = await admin
      .from("peach_chat_messages")
      .select("role,content")
      .eq("user_id", userId)
      .order("id", { ascending: false })
      .limit(14);
    if (historyError) throw new Error(`Не удалось загрузить историю: ${historyError.message}`);

    const history = (previous || []).reverse().map((row: { role: string; content: string }) => ({
      role: row.role,
      content: String(row.content).slice(0, 3500),
    }));
    const conversation = [...history, { role: "user", content: message }];

    const provider = (env("LLM_PROVIDER") || "openrouter").toLowerCase();
    const reply = provider === "gemini"
      ? await callGemini(conversation)
      : provider === "openrouter"
        ? await callOpenRouter(conversation)
        : (() => { throw new Error("LLM_PROVIDER должен быть openrouter или gemini."); })();

    const { data: saved, error: saveError } = await admin
      .from("peach_chat_messages")
      .insert([
        { user_id: userId, role: "user", content: message },
        { user_id: userId, role: "assistant", content: reply.slice(0, 3500) },
      ])
      .select("id,role,content,created_at");
    if (saveError) {
      console.error("Conversation save error:", saveError);
      return jsonResponse({ reply, saved: false });
    }

    return jsonResponse({ reply, saved: true, created_at: saved?.[1]?.created_at || new Date().toISOString() });
  } catch (error) {
    console.error("peach-chat error:", error);
    const message = error instanceof Error ? error.message : "Внутренняя ошибка сервера.";
    const status = /429|rate.?limit|quota|resource exhausted/i.test(message) ? 429 : 500;
    return jsonResponse({ error: message }, status);
  }
});
