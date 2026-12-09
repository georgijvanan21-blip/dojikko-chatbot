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

  const welcomeText = 'Вась! Ты пришёл!! ♡ Я Персик Мизулиной — твой слегка растерянный проводник по аниме-TikTok. Можем разбирать эдиты, искать аниме под настроение, придумывать подписи и просто обсуждать любимых персонажей.\n\nЯ уже почти подготовила список тем... кажется, положила его под бантик. Ладно, начнём с тебя!';

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
  }

  function setConnection(message, connected = false) {
    $('connectionLabel').textContent = message;
    $('onlineDot').style.background = connected ? '#9bd5b4' : '#e5a1b9';
    $('statusDot').style.background = connected ? '#9bd5b4' : '#e5a1b9';
  }

  function formatTime(value = new Date().toISOString()) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }

  function appendMessage(role, content, createdAt) {
    const empty = messagesEl.querySelector('.loading-state, .empty-state');
    if (empty) empty.remove();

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
    bubble.textContent = String(content || '');
    wrap.append(meta, bubble);
    article.append(avatar, wrap);
    messagesEl.append(article);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function showWelcome() {
    messagesEl.replaceChildren();
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.style.display = 'none';
    messagesEl.append(empty);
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

  async function loadHistory() {
    const { data, error } = await supabaseClient
      .from('peach_chat_messages')
      .select('id,role,content,created_at')
      .eq('user_id', session.user.id)
      .order('id', { ascending: true })
      .limit(80);

    if (error) throw error;
    messagesEl.replaceChildren();
    if (!data?.length) {
      showWelcome();
      return;
    }
    data.forEach((row) => appendMessage(row.role, row.content, row.created_at));
  }

  async function sendMessage(rawText) {
    const message = String(rawText || '').trim();
    if (!message || sending) return;
    if (message.length > 1200) {
      showToast('Сообщение слишком длинное — максимум 1200 символов.');
      return;
    }

    sending = true;
    sendButton.disabled = true;
    input.disabled = true;
    appendMessage('user', message);
    input.value = '';
    resizeInput();
    updateCounter();
    showTyping();

    try {
      const response = await fetch(`${config.SUPABASE_URL.replace(/\/$/, '')}/functions/v1/peach-chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
          'apikey': config.SUPABASE_PUBLISHABLE_KEY
        },
        body: JSON.stringify({ message })
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const friendly = payload?.error || (response.status === 429
          ? 'Вась, дай мне секундочку перевести дух. Попробуй чуть позже.'
          : 'Я запуталась в проводах от наушников. Попробуй ещё раз.');
        throw new Error(friendly);
      }
      if (!payload.reply) throw new Error('Персик не прислала ответ. Попробуй ещё раз.');
      hideTyping();
      appendMessage('assistant', payload.reply, payload.created_at);
    } catch (error) {
      hideTyping();
      appendMessage('assistant', `Ой, Вась, я споткнулась о серверную розетку… ${error?.message || 'Не удалось отправить сообщение.'}\n\nПопробуй ещё раз чуть позже. ♡`);
      showToast(error?.message || 'Ошибка соединения с AI.');
    } finally {
      sending = false;
      sendButton.disabled = false;
      input.disabled = false;
      input.focus();
    }
  }

  function resizeInput() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  }

  function updateCounter() {
    charCount.textContent = `${input.value.length} / 1200`;
  }

  async function clearHistory() {
    if (!supabaseClient || !session) return;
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
      throw new Error('Заполни SUPABASE_URL и SUPABASE_PUBLISHABLE_KEY в assets/config.js.');
    }
    if (!window.supabase?.createClient) {
      throw new Error('Не загрузилась библиотека Supabase JS. Проверь подключение к CDN.');
    }

    supabaseClient = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    session = data.session;
    if (!session) {
      const result = await supabaseClient.auth.signInAnonymously();
      if (result.error) throw result.error;
      session = result.data.session;
    }
    if (!session?.user?.id) throw new Error('Supabase не создал анонимную сессию. Проверь Anonymous Sign-Ins.');

    await loadHistory();
    setConnection('подключено', true);
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    sendMessage(input.value);
  });
  input.addEventListener('input', () => { resizeInput(); updateCounter(); });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  document.querySelectorAll('[data-prompt]').forEach((button) => {
    button.addEventListener('click', () => {
      input.value = button.dataset.prompt || '';
      resizeInput();
      updateCounter();
      input.focus();
    });
  });
  $('clearHistory').addEventListener('click', clearHistory);
  $('clearHistoryTop').addEventListener('click', clearHistory);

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
