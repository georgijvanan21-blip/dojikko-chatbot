import { marked } from 'https://cdn.jsdelivr.net/npm/marked@18.4.1/+esm';
import DOMPurify from 'https://cdn.jsdelivr.net/npm/dompurify@3.5.1/+esm';

(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const config = window.PEACH_CONFIG || {};
  const messagesEl = $('messages');
  const form = $('messageForm');
  const input = $('messageInput');
  const sendButton = $('sendButton');
  const charCount = $('charCount');
  const toast = $('toast');

  let supabaseClient = null;
  let session = null;
  let sending = false;
  let toastTimer = null;

  const MAX_MESSAGE_LENGTH = 1200;
  const HISTORY_LIMIT = 80;
  const welcomeText = 'Вась! Ты пришёл!! ♡ Я Персик Мизулиной — твой слегка растерянный проводник по аниме-TikTok. Можем разбирать эдиты, искать аниме под настроение, придумывать подписи и просто обсуждать любимых персонажей.\n\nЯ уже почти подготовила список тем... кажется, положила его под бантик. Ладно, начнём с тебя!';

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 3600);
  }

  function setConnection(message, connected = false) {
    $('connectionLabel').textContent = message;
    const color = connected ? '#9bd5b4' : '#e5a1b9';
    $('onlineDot').style.background = color;
    $('statusDot').style.background = color;
  }

  function formatTime(value = new Date().toISOString()) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }

  const markdownOptions = {
    gfm: true,
    breaks: true,
    pedantic: false,
    async: false,
  };

  const markdownSanitizeOptions = {
    ALLOWED_TAGS: [
      'a', 'blockquote', 'br', 'code', 'del', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'hr', 'li', 'ol', 'p', 'pre', 'strong', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul'
    ],
    ALLOWED_ATTR: ['href', 'title', 'class'],
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ['img', 'svg', 'math', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'video', 'audio'],
    FORBID_ATTR: ['style', 'onerror', 'onclick', 'onload'],
  };

  function renderAssistantMarkdown(target, markdownText) {
    try {
      const rendered = marked.parse(markdownText, markdownOptions);
      // Markdown parsers intentionally do not sanitize generated HTML. DOMPurify
      // removes scripts, event handlers, unsafe URLs and unsupported HTML before insertion.
      const safeFragment = DOMPurify.sanitize(rendered, {
        ...markdownSanitizeOptions,
        RETURN_DOM_FRAGMENT: true,
      });

      safeFragment.querySelectorAll('a[href]').forEach((link) => {
        const href = link.getAttribute('href') || '';
        if (/^https?:\/\//i.test(href)) {
          link.setAttribute('target', '_blank');
          link.setAttribute('rel', 'noopener noreferrer nofollow');
        }
      });

      target.replaceChildren(safeFragment);
    } catch (error) {
      console.error('Peach Markdown render error:', error);
      // A rendering problem should never make a reply disappear.
      target.textContent = markdownText;
      target.classList.remove('markdown-body');
    }
  }

  function appendMessage(role, content, createdAt) {
    messagesEl.querySelector('.loading-state, .empty-state')?.remove();

    const article = document.createElement('article');
    article.className = `message ${role === 'user' ? 'user' : 'assistant'}`;

    const avatar = document.createElement('div');
    avatar.className = 'message-avatar';
    avatar.textContent = role === 'user' ? 'В' : 'P';
    avatar.setAttribute('aria-hidden', 'true');

    const wrap = document.createElement('div');
    wrap.className = 'message-body-wrap';

    const meta = document.createElement('div');
    meta.className = 'message-meta';
    const author = document.createElement('span');
    author.textContent = role === 'user' ? 'ТЫ, ВАСЬ' : 'ПЕРСИК МИЗУЛИНОЙ';
    const time = document.createElement('time');
    time.textContent = formatTime(createdAt);
    meta.append(author, time);

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';
    const messageText = String(content || '');

    if (role === 'assistant') {
      bubble.classList.add('markdown-body');
      renderAssistantMarkdown(bubble, messageText);
    } else {
      // User input remains plain text; Markdown from the user is not interpreted.
      bubble.textContent = messageText;
    }

    wrap.append(meta, bubble);
    article.append(avatar, wrap);
    messagesEl.append(article);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function showWelcome() {
    messagesEl.replaceChildren();
    appendMessage('assistant', welcomeText);
  }

  function showTyping() {
    const article = document.createElement('article');
    article.className = 'message assistant typing';
    article.id = 'typingIndicator';

    const avatar = document.createElement('div');
    avatar.className = 'message-avatar';
    avatar.textContent = 'P';

    const wrap = document.createElement('div');
    wrap.className = 'message-body-wrap';
    const meta = document.createElement('div');
    meta.className = 'message-meta';
    meta.textContent = 'ПЕРСИК ПЕЧАТАЕТ';

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';
    for (let i = 0; i < 3; i += 1) bubble.append(document.createElement('i'));

    wrap.append(meta, bubble);
    article.append(avatar, wrap);
    messagesEl.append(article);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function hideTyping() {
    $('typingIndicator')?.remove();
  }

  function setSendingState(value) {
    sending = value;
    sendButton.disabled = value;
    input.disabled = value;
    $('clearHistory').disabled = value;
    $('clearHistoryTop').disabled = value;
  }

  function resizeInput() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  }

  function updateCounter() {
    charCount.textContent = `${input.value.length} / ${MAX_MESSAGE_LENGTH}`;
  }

  async function loadHistory() {
    const { data, error } = await supabaseClient
      .from('peach_chat_messages')
      .select('id,role,content,created_at')
      .eq('user_id', session.user.id)
      .order('id', { ascending: false })
      .limit(HISTORY_LIMIT);

    if (error) throw error;
    messagesEl.replaceChildren();
    if (!data?.length) {
      showWelcome();
      return;
    }

    // The query fetches the latest messages efficiently; display them oldest-first.
    data.reverse().forEach((row) => appendMessage(row.role, row.content, row.created_at));
  }

  async function postChatMessage(message, allowRefresh = true) {
    const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
    if (sessionError) throw sessionError;
    session = sessionData.session;
    if (!session?.access_token) throw new Error('Сессия закончилась. Обнови страницу, Вась.');

    const response = await fetch(`${config.SUPABASE_URL.replace(/\/$/, '')}/functions/v1/peach-chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session.access_token}`,
        'apikey': config.SUPABASE_PUBLISHABLE_KEY
      },
      body: JSON.stringify({ message })
    });

    // A long-open tab can keep an old local token. Refresh once and retry only on 401.
    if (response.status === 401 && allowRefresh) {
      const refreshed = await supabaseClient.auth.refreshSession();
      if (!refreshed.error && refreshed.data.session?.access_token) {
        session = refreshed.data.session;
        return postChatMessage(message, false);
      }
    }

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const fallback = response.status === 429
        ? 'Вась, дай мне секундочку перевести дух. Попробуй чуть позже.'
        : 'Я запуталась в проводах от наушников. Попробуй ещё раз.';
      throw new Error(payload?.error || fallback);
    }

    if (typeof payload.reply !== 'string' || !payload.reply.trim()) {
      throw new Error('Персик не прислала ответ. Попробуй ещё раз.');
    }
    return payload;
  }

  async function sendMessage(rawText) {
    const message = String(rawText || '').trim();
    if (!message || sending) return;
    if (message.length > MAX_MESSAGE_LENGTH) {
      showToast(`Сообщение слишком длинное — максимум ${MAX_MESSAGE_LENGTH} символов.`);
      return;
    }

    setSendingState(true);
    setConnection('Персик думает…', true);
    appendMessage('user', message);
    input.value = '';
    resizeInput();
    updateCounter();
    showTyping();

    try {
      const payload = await postChatMessage(message);
      hideTyping();
      appendMessage('assistant', payload.reply, payload.created_at);
      setConnection('подключено', true);
    } catch (error) {
      hideTyping();
      const detail = error?.message || 'Не удалось отправить сообщение.';
      appendMessage('assistant', `Ой, Вась, я споткнулась о серверную розетку… ${detail}\n\nПопробуй ещё раз чуть позже. ♡`);
      setConnection('проблема с ответом', false);
      showToast(detail);
    } finally {
      setSendingState(false);
      input.focus();
    }
  }

  async function clearHistory() {
    if (!supabaseClient || !session || sending) return;
    const confirmed = window.confirm('Очистить историю переписки Персика? Это удалит сохранённые сообщения из твоей сессии Supabase.');
    if (!confirmed) return;

    const { error } = await supabaseClient
      .from('peach_chat_messages')
      .delete()
      .eq('user_id', session.user.id);

    if (error) {
      showToast(`Не получилось очистить историю: ${error.message}`);
      return;
    }

    showWelcome();
    showToast('История очищена. Начинаем с чистого листа ♡');
  }

  async function init() {
    if (!config.SUPABASE_URL || config.SUPABASE_URL.includes('YOUR_PROJECT_REF') ||
        !config.SUPABASE_PUBLISHABLE_KEY || config.SUPABASE_PUBLISHABLE_KEY.includes('REPLACE_ME')) {
      throw new Error('Сначала заполни SUPABASE_URL и SUPABASE_PUBLISHABLE_KEY в assets/config.js.');
    }
    if (!window.supabase?.createClient) {
      throw new Error('Не загрузилась библиотека Supabase JS. Проверь подключение к CDN.');
    }

    supabaseClient = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });

    supabaseClient.auth.onAuthStateChange((_event, nextSession) => {
      if (nextSession) session = nextSession;
    });

    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    session = data.session;

    if (!session) {
      const result = await supabaseClient.auth.signInAnonymously();
      if (result.error) throw result.error;
      session = result.data.session;
    }

    if (!session?.user?.id) {
      throw new Error('Supabase не создал анонимную сессию. Проверь Anonymous Sign-Ins.');
    }

    await loadHistory();
    setConnection('подключено', true);
    input.disabled = false;
    sendButton.disabled = false;
    input.focus();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    sendMessage(input.value);
  });

  input.addEventListener('input', () => {
    resizeInput();
    updateCounter();
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  document.querySelectorAll('[data-prompt]').forEach((button) => {
    button.addEventListener('click', () => {
      if (input.disabled || sending) return;
      input.value = button.dataset.prompt || '';
      resizeInput();
      updateCounter();
      input.focus();
    });
  });

  $('clearHistory').addEventListener('click', clearHistory);
  $('clearHistoryTop').addEventListener('click', clearHistory);
  sendButton.disabled = true;
  input.disabled = true;

  init().catch((error) => {
    console.error('Peach chat init error:', error);
    messagesEl.replaceChildren();
    const panel = document.createElement('div');
    panel.className = 'loading-state';
    panel.textContent = error?.message || 'Не удалось подключиться к чату.';
    messagesEl.append(panel);
    $('chatSubtitle').textContent = 'ожидаем настройки подключения';
    setConnection('нет соединения', false);
    showToast(error?.message || 'Ошибка подключения.');
  });
})();
