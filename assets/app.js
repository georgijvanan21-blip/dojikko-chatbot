import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const config = window.DOJIKKO_CONFIG || {};
  const topic = String(config.CHAT_TOPIC || 'вставь свою тему').trim() || 'вставь свою тему';
  const botName = String(config.BOT_NAME || 'Додзикко');
  const ui = {
    status: $('connectionLabel'), threadList: $('threadList'), messages: $('messages'), welcome: $('welcomePanel'),
    form: $('messageForm'), input: $('messageInput'), send: $('sendButton'), notice: $('notice'), typing: $('typingRow'),
    topic: $('topicChip'), charCount: $('characterCount'), mobileMenu: $('mobileMenuButton'), sidebar: $('sidebar'), overlay: $('mobileOverlay')
  };
  let client;
  let user;
  let activeThreadId = null;
  let realtimeChannel = null;
  let isSending = false;
  let seenMessages = new Set();
  let threadsById = new Map();

  ui.topic.textContent = `Тема: ${topic}`;
  $('welcomeCopy').textContent = topic.toLowerCase() === 'вставь свою тему'
    ? 'Я Додзикко. Могу немного растеряться и случайно запутаться в собственных словах… но сначала расскажи, о чём сегодня поболтаем, Вась!'
    : `Я Додзикко. Немного рассеянная, зато очень стараюсь! Давай поговорим о теме «${topic}», Вась ♡`;

  function setStatus(text, online = true) {
    ui.status.textContent = text;
    ui.status.previousElementSibling?.classList.toggle('offline', !online);
  }
  function setNotice(text = '', isError = false) {
    ui.notice.textContent = text;
    ui.notice.classList.toggle('error', isError);
  }
  function showSetupError(message) {
    setStatus('нет соединения', false);
    setNotice(message, true);
    ui.threadList.innerHTML = '<div class="thread-empty">После настройки Supabase здесь появятся твои диалоги.</div>';
  }
  function escapeText(value) { return String(value ?? ''); }
  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' });
  }
  function scrollToBottom() { ui.messages.scrollTop = ui.messages.scrollHeight; }
  function updateComposer() {
    const length = ui.input.value.length;
    ui.charCount.textContent = `${length} / 2500`;
    ui.send.disabled = !user || isSending || !ui.input.value.trim();
    ui.input.disabled = !user || isSending;
  }
  function closeMobileSidebar() {
    ui.sidebar.classList.remove('open');
    ui.overlay.classList.remove('show');
  }
  function addMessage(row) {
    if (!row?.id || seenMessages.has(row.id)) return;
    seenMessages.add(row.id);
    const empty = ui.messages.querySelector('.messages-empty');
    empty?.remove();
    const isUser = row.role === 'user';
    const wrapper = document.createElement('article');
    wrapper.className = `message-row ${isUser ? 'user' : 'assistant'}`;
    wrapper.dataset.messageId = row.id;

    const avatar = document.createElement('div');
    avatar.className = 'message-avatar';
    avatar.textContent = isUser ? 'В' : '૮';
    avatar.setAttribute('aria-hidden', 'true');

    const content = document.createElement('div');
    content.className = 'message-content';
    const meta = document.createElement('div');
    meta.className = 'message-meta';
    const name = document.createElement('span');
    name.textContent = isUser ? 'Ты' : botName;
    const time = document.createElement('time');
    time.textContent = new Date(row.created_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    meta.append(name, time);

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';
    bubble.textContent = escapeText(row.content);
    content.append(meta, bubble);
    wrapper.append(avatar, content);
    ui.messages.append(wrapper);
    scrollToBottom();
  }
  function showWelcome(show) {
    ui.welcome.hidden = !show;
    ui.messages.hidden = show;
    if (show) ui.messages.replaceChildren();
  }
  async function ensureSession() {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    let session = data?.session;
    if (!session) {
      const result = await client.auth.signInAnonymously();
      if (result.error) throw result.error;
      session = result.data?.session;
    }
    if (!session?.user?.id) throw new Error('Supabase не создал гостевую сессию. Проверь Anonymous Sign-Ins.');
    user = session.user;
  }
  async function loadThreads() {
    const { data, error } = await client.from('dojikko_threads')
      .select('id,title,created_at,updated_at').order('updated_at', { ascending: false }).limit(50);
    if (error) throw error;
    threadsById = new Map((data || []).map((item) => [item.id, item]));
    renderThreads(data || []);
  }
  function renderThreads(rows) {
    ui.threadList.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement('div');
      empty.className = 'thread-empty';
      empty.textContent = 'Пока нет разговоров. Начнём?';
      ui.threadList.append(empty);
      return;
    }
    rows.forEach((row) => {
      const item = document.createElement('div');
      item.className = `thread-item${row.id === activeThreadId ? ' active' : ''}`;
      const open = document.createElement('button');
      open.type = 'button'; open.className = 'thread-open';
      const title = document.createElement('span'); title.className = 'thread-title'; title.textContent = row.title || 'Новый разговор';
      const date = document.createElement('span'); date.className = 'thread-date'; date.textContent = formatDate(row.updated_at || row.created_at);
      open.append(title, date);
      open.addEventListener('click', () => openThread(row.id).catch((err) => setNotice(err.message, true)));
      const remove = document.createElement('button');
      remove.type = 'button'; remove.className = 'thread-delete'; remove.textContent = '×';
      remove.title = 'Удалить диалог'; remove.setAttribute('aria-label', `Удалить диалог ${row.title || ''}`);
      remove.addEventListener('click', async (event) => {
        event.stopPropagation();
        if (!confirm('Удалить этот разговор вместе с сообщениями?')) return;
        const { error } = await client.from('dojikko_threads').delete().eq('id', row.id);
        if (error) { setNotice(error.message, true); return; }
        if (activeThreadId === row.id) {
          activeThreadId = null;
          if (realtimeChannel) { await client.removeChannel(realtimeChannel); realtimeChannel = null; }
          showWelcome(true);
        }
        await loadThreads();
      });
      item.append(open, remove);
      ui.threadList.append(item);
    });
  }
  async function createThread() {
    const { data, error } = await client.from('dojikko_threads')
      .insert({ user_id: user.id, title: 'Новый разговор' })
      .select('id,title,created_at,updated_at').single();
    if (error) throw error;
    threadsById.set(data.id, data);
    await loadThreads();
    await openThread(data.id);
    return data.id;
  }
  async function refreshThreadMessages(threadId) {
    const { data, error } = await client.from('dojikko_messages')
      .select('id,role,content,created_at').eq('thread_id', threadId)
      .order('created_at', { ascending: true }).limit(100);
    if (error || activeThreadId !== threadId) return;
    seenMessages = new Set();
    ui.messages.replaceChildren();
    (data || []).forEach(addMessage);
    if (!data?.length) {
      const empty = document.createElement('div');
      empty.className = 'messages-empty'; empty.textContent = 'Напиши первое сообщение, Вась ♡';
      empty.style.cssText = 'margin:auto;color:#b1a6ba;font-size:12px;';
      ui.messages.append(empty);
    }
  }
  async function subscribeToThread(threadId) {
    if (realtimeChannel) await client.removeChannel(realtimeChannel);
    realtimeChannel = client.channel(`dojikko-thread-${threadId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'dojikko_messages', filter: `thread_id=eq.${threadId}`
      }, () => { void refreshThreadMessages(threadId); })
      .subscribe((state) => {
        if (state === 'SUBSCRIBED') setStatus('на связи ♡', true);
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') setStatus('переподключаюсь…', false);
      });
  }
  async function openThread(threadId) {
    activeThreadId = threadId;
    setNotice();
    const { data, error } = await client.from('dojikko_messages')
      .select('id,role,content,created_at').eq('thread_id', threadId)
      .order('created_at', { ascending: true }).limit(100);
    if (error) throw error;
    seenMessages = new Set();
    ui.messages.replaceChildren();
    showWelcome(false);
    (data || []).forEach(addMessage);
    if (!data?.length) {
      const empty = document.createElement('div');
      empty.className = 'messages-empty'; empty.textContent = 'Напиши первое сообщение, Вась ♡';
      empty.style.cssText = 'margin:auto;color:#b1a6ba;font-size:12px;';
      ui.messages.append(empty);
    }
    renderThreads([...threadsById.values()].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)));
    await subscribeToThread(threadId);
    closeMobileSidebar();
  }
  async function sendMessage(text) {
    if (!text || isSending) return;
    isSending = true; updateComposer(); setNotice();
    ui.typing.hidden = false;
    try {
      if (!activeThreadId) await createThread();
      const { data, error } = await client.functions.invoke(config.FUNCTION_NAME || 'dojikko-chat', {
        body: { thread_id: activeThreadId, content: text }
      });
      if (error) {
        let detail = data?.error || error.message || 'Не удалось получить ответ.';
        if (error.context instanceof Response) {
          try {
            const body = await error.context.clone().json();
            detail = body?.error || detail;
          } catch { /* use the SDK error message */ }
        }
        throw new Error(detail);
      }
      if (data?.error) throw new Error(data.error);
      ui.input.value = '';
      ui.input.style.height = 'auto';
      await openThread(activeThreadId);
      await loadThreads();
    } catch (error) {
      setNotice(`Ой, Вась, я тут чуть-чуть запуталась: ${error?.message || 'не получилось отправить сообщение.'}`, true);
    } finally {
      isSending = false; ui.typing.hidden = true; updateComposer(); ui.input.focus();
    }
  }
  async function init() {
    if (!config.SUPABASE_URL || config.SUPABASE_URL.includes('YOUR_PROJECT_REF') ||
        !config.SUPABASE_PUBLISHABLE_KEY || config.SUPABASE_PUBLISHABLE_KEY.includes('REPLACE_ME')) {
      showSetupError('Сначала укажи URL и публичный ключ Supabase в assets/config.js, затем выполни SQL-миграцию и разверни Edge Function.');
      return;
    }
    client = createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    await ensureSession();
    await loadThreads();
    setStatus('на связи ♡', true);
    ui.input.disabled = false;
    ui.send.disabled = true;
    $('messageInput').focus();
    const firstThread = [...threadsById.values()].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))[0];
    if (firstThread) await openThread(firstThread.id);
    $('messageForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const text = ui.input.value.trim();
      if (!text) return;
      if (text.length > 2500) { setNotice('Сообщение слишком длинное — сократи его до 2500 символов.', true); return; }
      await sendMessage(text);
    });
    $('newChatButton').addEventListener('click', async () => {
      try { await createThread(); ui.input.focus(); } catch (error) { setNotice(error.message, true); }
    });
    ui.input.addEventListener('input', () => {
      ui.input.style.height = 'auto';
      ui.input.style.height = `${Math.min(ui.input.scrollHeight, 140)}px`;
      updateComposer();
    });
    ui.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault(); ui.form.requestSubmit();
      }
    });
    document.querySelectorAll('.suggestion').forEach((button) => {
      button.addEventListener('click', () => { ui.input.value = button.dataset.prompt || ''; updateComposer(); ui.form.requestSubmit(); });
    });
    ui.mobileMenu.addEventListener('click', () => { ui.sidebar.classList.add('open'); ui.overlay.classList.add('show'); });
    ui.overlay.addEventListener('click', closeMobileSidebar);
    window.addEventListener('pagehide', () => { if (realtimeChannel && client) client.removeChannel(realtimeChannel); }, { once: true });
    updateComposer();
  }
  init().catch((error) => {
    console.error('Dojikko init error:', error);
    showSetupError(error?.message || 'Не удалось подключить чат. Проверь настройки Supabase.');
  });
})();
