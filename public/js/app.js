import { encodeAttachmentFile, fetchSystemStatus, streamEmoChat } from './emo-api.js';
import { renderMarkdownInto } from './emo-markdown.js';
import { EmoStorage } from './emo-storage.js';

const CAPABILITIES = [
  {
    tag: 'Core',
    title: 'General AI Assistant',
    desc: 'Diskusi interaktif, pemahaman konteks percakapan, dan pengambilan keputusan berbasis data.',
    route: 'chat',
    mode: 'general',
    starter: 'Bantu saya menyusun kerangka pengambilan keputusan untuk memilih arsitektur backend.'
  },
  {
    tag: 'Engineering',
    title: 'AI Coding Assistant',
    desc: 'Buat kode multi-bahasa, deteksi bug, optimasi performa, dan penjelasan program.',
    route: 'coding',
    mode: 'coding',
    starter: 'Buat REST API validator dengan penanganan error terstruktur dalam JavaScript.'
  },
  {
    tag: 'Education',
    title: 'AI Learning Assistant',
    desc: 'Penjelasan materi sistematis, rangkuman konsep kompleks, serta latihan soal & pembahasan.',
    route: 'learning',
    mode: 'learning',
    starter: 'Jelaskan konsep Big-O Notation secara sistematis beserta contoh dan latihan soal.'
  },
  {
    tag: 'Intelligence',
    title: 'AI Research Assistant',
    desc: 'Riset terstruktur, pemisahan fakta & opini, serta referensi sumber (mendukung Google Search Grounding).',
    route: 'research',
    mode: 'research',
    starter: 'Bandingkan perkembangan standar WebGPU dan dampaknya pada aplikasi AI di browser.'
  },
  {
    tag: 'Multimodal',
    title: 'Data & Document Analysis',
    desc: 'Analisis PDF, CSV, JSON, tabel, dan rangkuman dokumen terstruktur.',
    route: 'analysis',
    mode: 'analysis',
    starter: 'Analisis dokumen atau dataset yang saya unggah menjadi laporan ringkas.'
  },
  {
    tag: 'Creation',
    title: 'AI Creative Studio',
    desc: 'Penulisan artikel, konsep bisnis, cerita, presentasi, dan strategi konten kreatif.',
    route: 'creative',
    mode: 'creative',
    starter: 'Rancang konsep produk SaaS edukasi beserta value proposition dan pitch deck outline.'
  },
  {
    tag: 'Logic',
    title: 'Reasoning & Problem Solving',
    desc: 'Pemecahan masalah bertahap, evaluasi opsi solusi, dan analisis kelebihan/kekurangan.',
    route: 'chat',
    mode: 'reasoning',
    starter: 'Pecahkan masalah bottleneck database berikut secara bertahap dan bandingkan 3 opsi solusi.'
  },
  {
    tag: 'Vision',
    title: 'AI Image Understanding',
    desc: 'Baca teks dalam gambar (OCR), pahami diagram, grafik, dan jelaskan objek visual.',
    route: 'analysis',
    mode: 'vision',
    starter: 'Baca teks dan jelaskan alur diagram pada gambar yang saya unggah.'
  }
];

const ROUTE_TITLES = {
  landing: 'EMO — Electronic Machine Intelligence',
  chat: 'AI Chat Workspace',
  explore: 'Explore AI Capabilities',
  coding: 'AI Coding Assistant',
  learning: 'AI Learning Assistant',
  research: 'AI Research Assistant',
  creative: 'AI Creative Studio',
  analysis: 'AI File & Image Analysis',
  settings: 'Settings & Memory Control',
  profile: 'User Profile & Cloud Sync'
};

const storage = new EmoStorage();

const state = {
  route: 'landing',
  chats: storage.loadLocalChats(),
  activeChatId: null,
  settings: storage.loadLocalSettings(),
  models: [],
  pendingAttachments: [],
  analysisAttachment: null,
  abortController: null,
  isStreaming: false,
  searchQuery: ''
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function showToast(msg) {
  const box = $('#toastContainer');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function getActiveChat() {
  return state.chats.find((c) => c.id === state.activeChatId) || null;
}

function createSourcesElement(sources, heading = 'Referensi Web:') {
  const box = document.createElement('div');
  box.className = 'sources-box';
  const strong = document.createElement('strong');
  strong.textContent = heading;
  const ul = document.createElement('ul');
  sources.forEach((s) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = s.uri;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = s.title || s.uri;
    li.appendChild(a);
    ul.appendChild(li);
  });
  box.append(strong, ul);
  return box;
}

function createChat({ title = 'Percakapan Baru', mode = 'general' } = {}) {
  const now = new Date().toISOString();
  const chat = {
    id: uid('chat'),
    title,
    mode,
    model: state.settings.defaultModel || 'auto',
    createdAt: now,
    updatedAt: now,
    messages: []
  };
  state.chats.unshift(chat);
  state.activeChatId = chat.id;
  storage.saveLocalChats(state.chats);
  storage.upsertConversationCloud(chat);
  renderHistoryList();
  renderActiveChat();
  return chat;
}

function navigate(route) {
  if (!ROUTE_TITLES[route]) route = 'landing';
  state.route = route;
  window.location.hash = route;

  $$('.view').forEach((v) => v.classList.remove('active'));
  $(`#view-${route}`)?.classList.add('active');

  $$('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.route === route);
  });

  $('#pageTitle').textContent = ROUTE_TITLES[route];
  closeMobileSidebar();

  if (route === 'chat' && !getActiveChat()) {
    if (state.chats.length > 0) state.activeChatId = state.chats[0].id;
    else createChat();
    renderActiveChat();
  }
  if (route === 'profile') updateProfileStats();
}

function closeMobileSidebar() {
  $('#sidebar').classList.remove('open');
  $('#sidebarBackdrop').classList.add('hidden');
}

function renderCapabilityCards() {
  const renderCard = (item, includeStarter) => {
    const card = document.createElement('div');
    card.className = 'cap-card';
    card.innerHTML = `
      <div>
        <span class="cap-tag">${item.tag}</span>
        <h4>${item.title}</h4>
        <p>${item.desc}</p>
      </div>
      <div class="studio-actions">
        <button class="btn-secondary btn-sm launch-btn" type="button">Buka Modul</button>
        ${includeStarter ? '<button class="btn-ghost btn-sm try-chat-btn" type="button">Coba di Chat</button>' : ''}
      </div>
    `;
    card.querySelector('.launch-btn').addEventListener('click', () => navigate(item.route));
    if (includeStarter) {
      card.querySelector('.try-chat-btn').addEventListener('click', () => {
        createChat({ title: item.title, mode: item.mode });
        navigate('chat');
        $('#chatInput').value = item.starter;
        $('#chatInput').focus();
      });
    }
    return card;
  };

  const landingGrid = $('#landingCapabilitiesGrid');
  const exploreGrid = $('#exploreGrid');
  landingGrid.innerHTML = '';
  exploreGrid.innerHTML = '';
  CAPABILITIES.forEach((cap) => {
    landingGrid.appendChild(renderCard(cap, false));
    exploreGrid.appendChild(renderCard(cap, true));
  });
}

function renderHistoryList() {
  const listEl = $('#conversationList');
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = state.chats.filter((c) => {
    if (!q) return true;
    return (
      c.title.toLowerCase().includes(q) ||
      c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  });

  $('#historyCount').textContent = String(state.chats.length);
  listEl.innerHTML = '';

  if (filtered.length === 0) {
    listEl.innerHTML = '<p class="muted-text" style="padding:8px;">Belum ada percakapan.</p>';
    return;
  }

  filtered.forEach((chat) => {
    const item = document.createElement('div');
    item.className = `conv-item ${chat.id === state.activeChatId ? 'active' : ''}`;

    const titleSpan = document.createElement('span');
    titleSpan.className = 'conv-title';
    titleSpan.textContent = chat.title;
    titleSpan.addEventListener('click', () => {
      state.activeChatId = chat.id;
      navigate('chat');
      renderHistoryList();
      renderActiveChat();
    });

    const actions = document.createElement('div');
    actions.className = 'conv-actions';

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'conv-btn';
    renameBtn.title = 'Ubah nama';
    renameBtn.textContent = '✎';
    renameBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = prompt('Nama baru percakapan:', chat.title);
      if (next && next.trim()) {
        chat.title = next.trim().slice(0, 80);
        chat.updatedAt = new Date().toISOString();
        storage.saveLocalChats(state.chats);
        storage.upsertConversationCloud(chat);
        renderHistoryList();
        renderActiveChat();
      }
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'conv-btn';
    delBtn.title = 'Hapus';
    delBtn.textContent = '✕';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!confirm(`Hapus "${chat.title}"?`)) return;
      state.chats = state.chats.filter((c) => c.id !== chat.id);
      storage.saveLocalChats(state.chats);
      storage.deleteConversationCloud(chat.id);
      if (state.activeChatId === chat.id) {
        state.activeChatId = state.chats[0]?.id || null;
      }
      renderHistoryList();
      renderActiveChat();
    });

    actions.append(renameBtn, delBtn);
    item.append(titleSpan, actions);
    listEl.appendChild(item);
  });
}

function renderActiveChat() {
  const chat = getActiveChat();
  const container = $('#chatMessages');
  container.innerHTML = '';

  if (!chat) return;
  $('#activeChatTitle').textContent = chat.title;
  $('#chatModeSelect').value = chat.mode || 'general';

  if (chat.messages.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'chat-empty-state';
    empty.innerHTML = `
      <h3>Siap membantu Anda berpikir lebih jauh.</h3>
      <p>Pilih mode kecerdasan, unggah dokumen/gambar, atau mulai dengan salah satu topik cepat:</p>
      <div class="starter-chips"></div>
    `;
    const chipsBox = empty.querySelector('.starter-chips');
    [
      'Rancang arsitektur aplikasi web skalabel',
      'Jelaskan cara kerja Neural Network secara intuitif',
      'Buat fungsi Python pembersih data CSV',
      'Bandingkan strategi go-to-market SaaS'
    ].forEach((promptText) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'starter-chip';
      btn.textContent = promptText;
      btn.addEventListener('click', () => {
        $('#chatInput').value = promptText;
        sendChatMessage();
      });
      chipsBox.appendChild(btn);
    });
    container.appendChild(empty);
    return;
  }

  chat.messages.forEach((msg, index) => {
    container.appendChild(buildMessageElement(msg, index === chat.messages.length - 1));
  });
  scrollToBottom(true);
}

function buildMessageElement(msg, isLast) {
  const row = document.createElement('div');
  row.className = `msg-row ${msg.role}`;
  row.dataset.msgId = msg.id;

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble markdown-body';

  if (msg.role === 'user') {
    renderMarkdownInto(bubble, msg.content);
    if (msg.attachmentNames?.length) {
      const attNote = document.createElement('div');
      attNote.className = 'muted-text';
      attNote.style.cssText = 'margin-bottom:6px;font-size:12px;';
      attNote.textContent = `Lampiran: ${msg.attachmentNames.join(', ')}`;
      bubble.prepend(attNote);
    }
  } else if (msg.isThinking && !msg.content) {
    bubble.innerHTML = `<div class="thinking-indicator"><span class="pulse-dot"></span><span>EMO sedang berpikir &amp; menganalisis...</span></div>`;
  } else {
    renderMarkdownInto(bubble, msg.content);
    if (msg.grounding?.length) {
      bubble.appendChild(createSourcesElement(msg.grounding));
    }
  }

  row.appendChild(bubble);

  if (msg.role === 'assistant' && !msg.isThinking) {
    const meta = document.createElement('div');
    meta.className = 'msg-meta-row';
    const modelSpan = document.createElement('span');
    modelSpan.textContent = msg.modelUsed || 'EMO';
    meta.appendChild(modelSpan);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn-ghost btn-xs';
    copyBtn.textContent = 'Salin';
    copyBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(msg.content);
      showToast('Respons disalin ke clipboard');
    });
    meta.appendChild(copyBtn);

    if (isLast) {
      const regenBtn = document.createElement('button');
      regenBtn.type = 'button';
      regenBtn.className = 'btn-ghost btn-xs';
      regenBtn.textContent = 'Buat Ulang';
      regenBtn.addEventListener('click', regenerateLastResponse);
      meta.appendChild(regenBtn);
    }

    row.appendChild(meta);
  }

  return row;
}

function scrollToBottom(force = false) {
  const el = $('#chatMessages');
  if (!el) return;
  const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  if (force || nearBottom) {
    el.scrollTop = el.scrollHeight;
  }
}

function renderPendingAttachments() {
  const box = $('#chatAttachmentPreview');
  box.innerHTML = '';
  if (state.pendingAttachments.length === 0) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  state.pendingAttachments.forEach((att, idx) => {
    const chip = document.createElement('div');
    chip.className = 'att-chip';
    if (att.previewUrl) {
      const img = document.createElement('img');
      img.src = att.previewUrl;
      img.alt = '';
      chip.appendChild(img);
    } else {
      const icon = document.createElement('span');
      icon.textContent = '📄';
      chip.appendChild(icon);
    }
    const label = document.createElement('span');
    label.textContent = att.name;
    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.title = 'Hapus';
    rmBtn.textContent = '✕';
    rmBtn.addEventListener('click', () => {
      state.pendingAttachments.splice(idx, 1);
      renderPendingAttachments();
    });
    chip.append(label, rmBtn);
    box.appendChild(chip);
  });
}

async function sendChatMessage(overrideHistory = null) {
  if (state.isStreaming) return;
  let chat = getActiveChat();
  if (!chat) chat = createChat();

  let userText = '';
  let attachmentsToSend = [];

  if (!overrideHistory) {
    userText = $('#chatInput').value.trim();
    if (!userText && state.pendingAttachments.length === 0) return;

    attachmentsToSend = [...state.pendingAttachments];
    if (chat.messages.length === 0 && userText) {
      chat.title = userText.slice(0, 46) + (userText.length > 46 ? '...' : '');
    }

    const userMsg = {
      id: uid('msg'),
      role: 'user',
      content: userText || 'Tolong analisis lampiran ini.',
      attachmentNames: attachmentsToSend.map((a) => a.name),
      createdAt: new Date().toISOString()
    };
    chat.messages.push(userMsg);
    storage.upsertMessageCloud(chat.id, userMsg);

    $('#chatInput').value = '';
    $('#chatInput').style.height = 'auto';
    state.pendingAttachments = [];
    renderPendingAttachments();
  }

  const assistantMsg = {
    id: uid('msg'),
    role: 'assistant',
    content: '',
    modelUsed: '',
    grounding: [],
    isThinking: true,
    createdAt: new Date().toISOString()
  };
  chat.messages.push(assistantMsg);
  chat.updatedAt = new Date().toISOString();
  renderHistoryList();
  renderActiveChat();

  state.isStreaming = true;
  state.abortController = new AbortController();
  $('#btnStopGeneration').classList.remove('hidden');
  $('#btnSendChat').disabled = true;

  const historyPayload = (overrideHistory || chat.messages.slice(0, -1)).map((m) => ({
    role: m.role,
    content: m.content
  }));

  try {
    await streamEmoChat(
      {
        messages: historyPayload,
        mode: chat.mode || 'general',
        model: $('#globalModelSelect').value || state.settings.defaultModel,
        language: state.settings.language,
        tone: state.settings.tone,
        enableSearch: $('#toggleWebSearch').checked,
        memoryEnabled: state.settings.memoryEnabled,
        customMemory: state.settings.customMemory,
        attachments: attachmentsToSend.map(({ previewUrl, ...rest }) => rest)
      },
      {
        signal: state.abortController.signal,
        onMeta: (meta) => {
          assistantMsg.modelUsed = meta.modelLabel || meta.modelId;
        },
        onDelta: (delta) => {
          assistantMsg.isThinking = false;
          assistantMsg.content += delta;
          const row = $(`[data-msg-id="${assistantMsg.id}"] .msg-bubble`);
          if (row) renderMarkdownInto(row, assistantMsg.content);
          scrollToBottom();
        },
        onGrounding: (g) => {
          assistantMsg.grounding = g.sources || [];
        },
        onDone: () => {
          assistantMsg.isThinking = false;
        },
        onError: (err) => {
          assistantMsg.isThinking = false;
          assistantMsg.content += `\n\n> **Peringatan Sistem:** ${err.message}`;
        }
      }
    );
  } catch (err) {
    assistantMsg.isThinking = false;
    if (err.name === 'AbortError') {
      assistantMsg.content += assistantMsg.content ? '\n\n*(Generasi dihentikan oleh pengguna)*' : '*(Generasi dihentikan)*';
    } else {
      assistantMsg.content = `**Gagal memproses permintaan:** ${err.message}`;
      showToast(err.message);
    }
  } finally {
    state.isStreaming = false;
    state.abortController = null;
    $('#btnStopGeneration').classList.add('hidden');
    $('#btnSendChat').disabled = false;
    chat.updatedAt = new Date().toISOString();
    storage.saveLocalChats(state.chats);
    storage.upsertConversationCloud(chat);
    storage.upsertMessageCloud(chat.id, assistantMsg);
    renderActiveChat();
  }
}

async function regenerateLastResponse() {
  const chat = getActiveChat();
  if (!chat || state.isStreaming || chat.messages.length === 0) return;
  if (chat.messages[chat.messages.length - 1].role === 'assistant') {
    chat.messages.pop();
  }
  await sendChatMessage(chat.messages);
}

async function runStudioStream({ outputEl, sourcesEl = null, mode, promptText, enableSearch = false, attachments = [] }) {
  outputEl.innerHTML = `<div class="thinking-indicator"><span class="pulse-dot"></span><span>EMO sedang memproses...</span></div>`;
  if (sourcesEl) {
    sourcesEl.classList.add('hidden');
    sourcesEl.innerHTML = '';
  }

  let fullText = '';
  let groundingSources = [];
  const controller = new AbortController();

  try {
    await streamEmoChat(
      {
        messages: [{ role: 'user', content: promptText }],
        mode,
        model: $('#globalModelSelect').value || state.settings.defaultModel,
        language: state.settings.language,
        tone: state.settings.tone,
        enableSearch,
        memoryEnabled: state.settings.memoryEnabled,
        customMemory: state.settings.customMemory,
        attachments
      },
      {
        signal: controller.signal,
        onDelta: (delta) => {
          fullText += delta;
          renderMarkdownInto(outputEl, fullText);
        },
        onGrounding: (g) => {
          groundingSources = g.sources || [];
        },
        onError: (err) => {
          fullText += `\n\n> **Error:** ${err.message}`;
          renderMarkdownInto(outputEl, fullText);
        }
      }
    );

    if (sourcesEl && groundingSources.length > 0) {
      sourcesEl.classList.remove('hidden');
      sourcesEl.replaceChildren(createSourcesElement(groundingSources, 'Sumber Referensi:'));
    }
  } catch (err) {
    renderMarkdownInto(outputEl, `**Error:** ${err.message}`);
    showToast(err.message);
  }
  return fullText;
}

function hydrateSettingsUI() {
  $('#settingDefaultModel').value = state.settings.defaultModel;
 
