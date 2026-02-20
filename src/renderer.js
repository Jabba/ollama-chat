'use strict';

const OLLAMA_BASE = 'http://localhost:11434';

// ── State ──────────────────────────────────────────────────────────────────
let currentModel       = null;
let messages           = [];   // full conversation history sent to Ollama
let isStreaming        = false;
let currentChatId      = null;
let currentChatTitle   = '';
let currentChatCreatedAt = null;
let chatList           = [];   // in-memory mirror of all saved chats

// ── DOM refs ───────────────────────────────────────────────────────────────
const modelSelect    = document.getElementById('model-select');
const newChatBtn     = document.getElementById('new-chat-btn');
const clearBtn       = document.getElementById('clear-btn');
const messagesEl     = document.getElementById('messages');
const welcomeEl      = document.getElementById('welcome');
const messageInput   = document.getElementById('message-input');
const sendBtn        = document.getElementById('send-btn');
const statusDot      = document.getElementById('status-dot');
const statusText     = document.getElementById('status-text');
const topbarModel    = document.getElementById('topbar-model');
const chatListEl     = document.getElementById('chat-list');

// ── Initialise ─────────────────────────────────────────────────────────────
async function init() {
  const chatsPromise = window.electronAPI.chats.loadAll();
  loadModels(); // run concurrently
  chatList = await chatsPromise;
  renderChatList();
}
init();

// ── Model loading ──────────────────────────────────────────────────────────
async function loadModels() {
  try {
    const res  = await fetch(`${OLLAMA_BASE}/api/tags`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const models = data.models ?? [];

    modelSelect.innerHTML = '';

    if (models.length === 0) {
      modelSelect.innerHTML = '<option value="">No models installed</option>';
      setStatus(false, 'No models found');
      return;
    }

    models.forEach(m => {
      const opt = document.createElement('option');
      opt.value       = m.name;
      opt.textContent = m.name;
      modelSelect.appendChild(opt);
    });

    modelSelect.disabled = false;
    setModel(models[0].name);
    setStatus(true, 'Connected');
  } catch {
    modelSelect.innerHTML = '<option value="">Ollama not running</option>';
    setStatus(false, 'Ollama offline');
    messageInput.placeholder = 'Start Ollama first (ollama serve), then reload.';
  }
}

function setModel(name) {
  currentModel            = name;
  topbarModel.textContent = name;
  messageInput.disabled   = false;
  updateSendBtn();
}

// ── Status indicator ───────────────────────────────────────────────────────
function setStatus(online, label) {
  statusDot.className    = 'status-dot ' + (online ? 'online' : 'offline');
  statusText.textContent = label;
}

// ── New / Clear chat ───────────────────────────────────────────────────────
function resetChat() {
  messages             = [];
  currentChatId        = null;
  currentChatTitle     = '';
  currentChatCreatedAt = null;
  messagesEl.innerHTML = '';
  messagesEl.appendChild(welcomeEl);
  welcomeEl.style.display = 'flex';
  renderChatList();
}

newChatBtn.addEventListener('click', resetChat);
clearBtn.addEventListener('click', resetChat);

// ── Model select ───────────────────────────────────────────────────────────
modelSelect.addEventListener('change', () => {
  if (modelSelect.value) setModel(modelSelect.value);
});

// ── Input behaviour ────────────────────────────────────────────────────────
messageInput.addEventListener('input', () => {
  autoResize(messageInput);
  updateSendBtn();
});

messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (!sendBtn.disabled) sendMessage();
  }
});

sendBtn.addEventListener('click', sendMessage);

function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 180) + 'px';
}

function updateSendBtn() {
  const hasText = messageInput.value.trim().length > 0;
  const ready   = hasText && currentModel && !isStreaming;
  sendBtn.disabled = !ready;
}

// ── Sending a message ──────────────────────────────────────────────────────
async function sendMessage() {
  if (isStreaming || !currentModel) return;
  const content = messageInput.value.trim();
  if (!content) return;

  // Assign id/title for new chats on first send
  if (currentChatId === null) {
    currentChatId        = Date.now().toString();
    currentChatTitle     = content.slice(0, 45);
    currentChatCreatedAt = parseInt(currentChatId);
  }

  // Clear input
  messageInput.value = '';
  autoResize(messageInput);
  isStreaming = true;
  updateSendBtn();

  // Hide welcome screen on first message
  welcomeEl.style.display = 'none';

  // Add to conversation
  messages.push({ role: 'user', content });

  // Render user bubble
  appendMessage('user', content);

  // Render assistant placeholder
  const assistantBubble = appendStreamingPlaceholder();

  let fullContent = '';

  try {
    const res = await fetch(`${OLLAMA_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: currentModel,
        messages,
        stream: true,
      }),
    });

    if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}`);

    const reader  = res.body.getReader();
    const decoder = new TextDecoder();
    let   buffer  = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // Lines are newline-delimited JSON
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep incomplete last line

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const data = JSON.parse(line);
          if (data.message?.content) {
            fullContent += data.message.content;
            updateStreamingBubble(assistantBubble, fullContent);
          }
        } catch {
          // skip malformed line
        }
      }
    }

    finaliseAssistantBubble(assistantBubble, fullContent);
    messages.push({ role: 'assistant', content: fullContent });
    await saveCurrentChat();

  } catch (err) {
    showBubbleError(assistantBubble, err.message);
  } finally {
    isStreaming = false;
    updateSendBtn();
    scrollToBottom();
  }
}

// ── Persistence ────────────────────────────────────────────────────────────
async function saveCurrentChat() {
  const chatObj = {
    id:        currentChatId,
    title:     currentChatTitle,
    model:     currentModel,
    messages:  [...messages],
    createdAt: currentChatCreatedAt,
    updatedAt: Date.now(),
  };
  await window.electronAPI.chats.save(chatObj);
  const idx = chatList.findIndex(c => c.id === currentChatId);
  if (idx >= 0) {
    chatList[idx] = chatObj;
  } else {
    chatList.unshift(chatObj);
  }
  renderChatList();
}

async function deleteChat(id) {
  await window.electronAPI.chats.delete(id);
  chatList = chatList.filter(c => c.id !== id);
  if (currentChatId === id) {
    resetChat();
  } else {
    renderChatList();
  }
}

// ── Sidebar chat list ──────────────────────────────────────────────────────
function renderChatList() {
  chatListEl.innerHTML = '';
  for (const chat of chatList) {
    const item = document.createElement('div');
    item.className  = 'chat-item' + (chat.id === currentChatId ? ' active' : '');
    item.dataset.id = chat.id;

    const title = document.createElement('span');
    title.className   = 'chat-item-title';
    title.textContent = chat.title || 'Untitled';

    const deleteBtn = document.createElement('button');
    deleteBtn.className   = 'chat-item-delete';
    deleteBtn.title       = 'Delete';
    deleteBtn.textContent = '×';
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteChat(chat.id);
    });

    item.appendChild(title);
    item.appendChild(deleteBtn);
    item.addEventListener('click', () => openChat(chat));
    chatListEl.appendChild(item);
  }
}

function openChat(chat) {
  currentChatId        = chat.id;
  currentChatTitle     = chat.title;
  currentChatCreatedAt = chat.createdAt;
  messages             = [...chat.messages];

  // Switch model to match chat
  if (chat.model) {
    const opt = Array.from(modelSelect.options).find(o => o.value === chat.model);
    if (opt) {
      modelSelect.value = chat.model;
      setModel(chat.model);
    }
  }

  // Render messages
  messagesEl.innerHTML = '';
  if (messages.length === 0) {
    messagesEl.appendChild(welcomeEl);
    welcomeEl.style.display = 'flex';
  } else {
    welcomeEl.style.display = 'none';
    for (const msg of messages) {
      const row = appendMessage(msg.role, msg.content);
      if (msg.role === 'assistant') {
        addCopyButton(row, msg.content);
      }
    }
  }

  renderChatList();
}

// ── Message rendering ──────────────────────────────────────────────────────
function appendMessage(role, content) {
  const row    = buildMessageRow(role);
  const bubble = row.querySelector('.message-bubble');

  if (role === 'user') {
    bubble.textContent = content;
  } else {
    bubble.innerHTML = window.electronAPI.parseMarkdown(content);
  }

  messagesEl.appendChild(row);
  scrollToBottom();
  return row;
}

function appendStreamingPlaceholder() {
  const row    = buildMessageRow('assistant');
  const bubble = row.querySelector('.message-bubble');

  // Insert blinking cursor
  const cursor = document.createElement('span');
  cursor.className = 'typing-cursor';
  bubble.appendChild(cursor);

  messagesEl.appendChild(row);
  scrollToBottom();
  return bubble;
}

function updateStreamingBubble(bubble, content) {
  bubble.innerHTML = window.electronAPI.parseMarkdown(content);

  // Re-add cursor at the end
  const cursor = document.createElement('span');
  cursor.className = 'typing-cursor';
  bubble.appendChild(cursor);

  scrollToBottom();
}

function finaliseAssistantBubble(bubble, content) {
  bubble.innerHTML = window.electronAPI.parseMarkdown(content || '*(empty response)*');
  addCopyButton(bubble.closest('.message'), content);
}

function showBubbleError(bubble, msg) {
  bubble.innerHTML = `<span class="message-error">⚠ Error: ${escapeHtml(msg)}</span>`;
}

function buildMessageRow(role) {
  const row = document.createElement('div');
  row.className = `message ${role}`;

  const avatar = document.createElement('div');
  avatar.className   = 'message-avatar';
  avatar.textContent = role === 'user' ? 'U' : 'AI';

  const body = document.createElement('div');
  body.className = 'message-body';

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';

  body.appendChild(bubble);
  row.appendChild(avatar);
  row.appendChild(body);
  return row;
}

function addCopyButton(row, content) {
  const actions = document.createElement('div');
  actions.className = 'message-actions';

  const btn = document.createElement('button');
  btn.className   = 'copy-btn';
  btn.textContent = 'Copy';
  btn.addEventListener('click', () => {
    navigator.clipboard.writeText(content).then(() => {
      btn.textContent = 'Copied!';
      btn.classList.add('copied');
      setTimeout(() => {
        btn.textContent = 'Copy';
        btn.classList.remove('copied');
      }, 2000);
    });
  });

  actions.appendChild(btn);
  row.querySelector('.message-body').appendChild(actions);
}

// ── Helpers ────────────────────────────────────────────────────────────────
function scrollToBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
