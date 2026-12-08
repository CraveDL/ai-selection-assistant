/* 内容脚本：监听划词、显示悬浮按钮与结果面板（Shadow DOM 隔离样式） */
(() => {
  'use strict';
  if (window.__stAiSelectionLoaded) return;
  window.__stAiSelectionLoaded = true;

  const ST = globalThis.ST;
  const MD = globalThis.STMarkdown;
  const isTop = window.top === window;

  let config = null;
  ST.loadConfig().then((c) => (config = c)).catch(() => (config = ST.defaultConfig()));

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.config) {
      config = ST.normalizeConfig(changes.config.newValue);
      if (panel.open) {
        applyAppearance();
        renderModelSelect();
        renderTabs();
      }
    }
  });

  /* ================= 工具函数 ================= */
  const h = (tag, attrs, ...children) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) if (c != null) el.append(c);
    return el;
  };

  const ICONS = {
    logo: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-4.5 3.5V17H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm3 4v1.6h10V8H7Zm0 3.6v1.6h7v-1.6H7Z"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/></svg>',
    pin: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M16 3v2l-1 1v5l3 3v2h-5v5l-1 1-1-1v-5H6v-2l3-3V6L8 5V3h8Z"/></svg>',
    gear: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 8.5A3.5 3.5 0 1 0 12 15.5 3.5 3.5 0 0 0 12 8.5Zm8.6 4.9-1.9-.3a7 7 0 0 1-.7 1.6l1.1 1.6-2 2-1.6-1.1c-.5.3-1 .5-1.6.7l-.3 1.9h-2.8l-.3-1.9a7 7 0 0 1-1.6-.7l-1.6 1.1-2-2 1.1-1.6c-.3-.5-.5-1-.7-1.6l-1.9-.3v-2.8l1.9-.3c.2-.6.4-1.1.7-1.6L5 6.9l2-2 1.6 1.1c.5-.3 1-.5 1.6-.7l.3-1.9h2.8l.3 1.9c.6.2 1.1.4 1.6.7L16.9 5l2 2-1.1 1.6c.3.5.5 1 .7 1.6l1.9.3v2.9Z"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M8 3h11a2 2 0 0 1 2 2v11h-2V5H8V3Zm-3 4h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm0 2v11h11V9H5Z"/></svg>',
    retry: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 4a8 8 0 0 1 7.7 6h-2.1A6 6 0 1 0 18 14h2a8 8 0 1 1-8-10Zm4 0h5v5l-5-5Z"/></svg>',
    stop: '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>',
    send: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M3 20.5 21 12 3 3.5V10l12 2-12 2z"/></svg>',
    speak: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4Zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4ZM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6Z"/></svg>',
    replace: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 7h11l-3-3 1.4-1.4L19 8.2l-5.6 5.6L12 12.4l3-3H4V7Zm16 10H9l3 3-1.4 1.4L5 15.8l5.6-5.6 1.4 1.4-3 3h11v2.4Z"/></svg>'
  };
  const svg = (name) => h('span', { class: 'ico', html: ICONS[name] });

  function isBlacklisted() {
    const list = String(config?.settings.blacklist || '')
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const host = location.hostname;
    return list.some((p) => {
      if (p.includes('*')) {
        const re = new RegExp('^' + p.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
        return re.test(host) || re.test(location.href);
      }
      return host === p || host.endsWith('.' + p) || location.href.startsWith(p);
    });
  }

  function deepActiveElement() {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  }

  function windowAround(full, start, end, max) {
    if (!full || !(max > 0)) return '';
    const len = end - start;
    if (full.length <= max) return full;
    const pad = Math.max(0, Math.floor((max - len) / 2));
    let s = Math.max(0, start - pad);
    let e = Math.min(full.length, end + pad);
    // 尽量对齐到句子边界
    const head = full.slice(s, start);
    const m = head.match(/[.!?。！？;；]\s*/);
    if (s > 0 && m && m.index < head.length - 1) s += m.index + m[0].length;
    const tail = full.slice(end, e);
    const t = tail.search(/[.!?。！？;；](\s|$)/);
    if (e < full.length && t >= 0) e = end + t + 1;
    return (s > 0 ? '…' : '') + full.slice(s, e).trim() + (e < full.length ? '…' : '');
  }

  function blockAncestor(node) {
    let el = node.nodeType === 1 ? node : node.parentElement;
    while (el && el !== document.body && el !== document.documentElement) {
      const d = getComputedStyle(el).display;
      if (/^(block|list-item|table-cell|flex|grid|table)$/.test(d)) return el;
      el = el.parentElement;
    }
    return el || document.body;
  }

  /** 读取当前选区：文本、上下文、位置、是否可编辑 */
  function getSelectionInfo() {
    const rawMax = config?.settings.maxContextChars;
    const max = rawMax == null || rawMax === '' ? 600 : Number(rawMax);
    const ae = deepActiveElement();
    if (ae && (ae.tagName === 'TEXTAREA' || (ae.tagName === 'INPUT' && /^(text|search|url|email|)$/i.test(ae.type || '')))) {
      try {
        const s = ae.selectionStart;
        const e = ae.selectionEnd;
        if (s != null && e > s) {
          const text = ae.value.slice(s, e);
          if (text.trim()) {
            return { text, context: windowAround(ae.value, s, e, max), rect: ae.getBoundingClientRect(), editable: { el: ae, start: s, end: e } };
          }
        }
      } catch (_) { /* 某些 input 类型不支持 selectionStart */ }
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const text = sel.toString();
    if (!text.trim()) return null;
    const range = sel.getRangeAt(0);
    let rect = range.getBoundingClientRect();
    if (!rect.width && !rect.height) {
      const rects = range.getClientRects();
      if (rects.length) rect = rects[rects.length - 1];
    }
    let context = '';
    try {
      const block = blockAncestor(range.commonAncestorContainer);
      const full = (block.innerText || block.textContent || '').replace(/\s+\n/g, '\n');
      const norm = text.trim();
      const idx = full.indexOf(norm);
      if (idx >= 0) context = windowAround(full, idx, idx + norm.length, max);
      else context = max > 0 ? full.slice(0, max) : '';
    } catch (_) { /* ignore */ }
    let editable = null;
    const host = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
    if (host && host.isContentEditable) editable = { range: range.cloneRange() };
    return { text, context, rect, editable };
  }

  /* ================= Shadow DOM 宿主 ================= */
  let root = null;
  let hostEl = null;
  let cssReady = Promise.resolve();
  function ensureRoot() {
    if (root && hostEl.isConnected) return root;
    if (hostEl && root) {
      // 宿主被页面移除（如 SPA 重渲染），重新挂载
      (document.body || document.documentElement).appendChild(hostEl);
      return root;
    }
    hostEl = document.createElement('st-ai-selection');
    hostEl.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647; visibility: hidden;';
    root = hostEl.attachShadow({ mode: 'closed' });
    const link = h('link', { rel: 'stylesheet', href: chrome.runtime.getURL('src/content/panel.css') });
    cssReady = new Promise((resolve) => {
      link.onload = link.onerror = () => {
        hostEl.style.visibility = 'visible';
        resolve();
      };
    });
    root.append(link);
    (document.body || document.documentElement).appendChild(hostEl);
    return root;
  }
  const inOurUI = (e) => hostEl && e.composedPath().includes(hostEl);

  /* ================= 悬浮按钮 ================= */
  let bubble = null;
  let bubbleInfo = null;
  function showBubble(x, y, info) {
    ensureRoot();
    bubbleInfo = info;
    if (!bubble) {
      bubble = h('button', { class: 'st-bubble', title: 'AI 划词（Alt+Q）' }, svg('logo'));
      bubble.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      bubble.addEventListener('click', (e) => {
        e.stopPropagation();
        const info = bubbleInfo;
        hideBubble();
        if (info) openPanel(info);
      });
      root.append(bubble);
    }
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    bubble.style.left = Math.min(x + 10, vw - 40) + 'px';
    bubble.style.top = Math.min(y + 12, vh - 40) + 'px';
    bubble.classList.remove('show');
    void bubble.offsetWidth;
    bubble.classList.add('show');
    applyAppearance();
  }
  function hideBubble() {
    bubble?.classList.remove('show');
    bubbleInfo = null;
  }

  /* ================= 面板 ================= */
  const panel = {
    open: false,
    el: null,
    pinned: false,
    info: null,
    vars: null,
    modeId: null,
    results: new Map(), // modeId -> { conv: [], input: '', started: bool }
    ports: new Set(),
    override: null,
    dragged: false
  };

  function buildPanel() {
    ensureRoot();
    const el = h('div', { class: 'st-panel', role: 'dialog' });
    el.innerHTML = '';
    const header = h('div', { class: 'st-header' },
      h('span', { class: 'st-logo' }, svg('logo')),
      h('select', { class: 'st-model', title: '切换模型' }),
      h('span', { class: 'st-spacer' }),
      h('button', { class: 'st-icon-btn st-pin', title: '固定面板（点击外部不关闭）' }, svg('pin')),
      h('button', { class: 'st-icon-btn st-settings', title: '设置' }, svg('gear')),
      h('button', { class: 'st-icon-btn st-close', title: '关闭 (Esc)' }, svg('close'))
    );
    const source = h('div', { class: 'st-source' },
      h('div', { class: 'st-source-text', title: '点击展开/收起' }),
      h('div', { class: 'st-source-actions' },
        h('button', { class: 'st-icon-btn st-speak', title: '朗读原文' }, svg('speak'))
      )
    );
    const tabs = h('div', { class: 'st-tabs' });
    const body = h('div', { class: 'st-body' });
    const footer = h('div', { class: 'st-footer' },
      h('div', { class: 'st-actions' },
        h('span', { class: 'st-meta' }),
        h('button', { class: 'st-icon-btn st-replace', title: '用结果替换原文' }, svg('replace')),
        h('button', { class: 'st-icon-btn st-copy', title: '复制结果' }, svg('copy')),
        h('button', { class: 'st-icon-btn st-retry', title: '重新生成' }, svg('retry')),
        h('button', { class: 'st-icon-btn st-stop', title: '停止' }, svg('stop'))
      ),
      h('div', { class: 'st-input-row' },
        h('textarea', { class: 'st-input', rows: '1', placeholder: '继续追问…（Enter 发送，Shift+Enter 换行）' }),
        h('button', { class: 'st-send', title: '发送' }, svg('send'))
      )
    );
    el.append(header, source, tabs, body, footer);

    // 事件
    header.addEventListener('mousedown', startDrag);
    el.querySelector('.st-close').addEventListener('click', closePanel);
    el.querySelector('.st-pin').addEventListener('click', () => {
      panel.pinned = !panel.pinned;
      el.querySelector('.st-pin').classList.toggle('active', panel.pinned);
    });
    el.querySelector('.st-settings').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'openOptions' }));
    el.querySelector('.st-source-text').addEventListener('click', (e) => e.currentTarget.classList.toggle('expanded'));
    el.querySelector('.st-speak').addEventListener('click', () => speak(panel.vars?.text || ''));
    el.querySelector('.st-copy').addEventListener('click', copyResult);
    el.querySelector('.st-retry').addEventListener('click', regenerate);
    el.querySelector('.st-stop').addEventListener('click', stopCurrent);
    el.querySelector('.st-replace').addEventListener('click', replaceSelection);
    el.querySelector('.st-send').addEventListener('click', sendInput);
    el.querySelector('.st-model').addEventListener('change', onModelChange);
    const input = el.querySelector('.st-input');
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendInput();
      }
    });
    input.addEventListener('input', () => autoGrow(input));
    // 阻止宿主页面的快捷键干扰输入
    for (const t of ['keyup', 'keypress']) input.addEventListener(t, (e) => e.stopPropagation());
    body.addEventListener('scroll', () => {
      panel.stickBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 30;
    });
    root.append(el);
    panel.el = el;
  }

  function autoGrow(t) {
    t.style.height = 'auto';
    t.style.height = Math.min(t.scrollHeight, 120) + 'px';
  }

  function applyAppearance() {
    if (!config) return;
    const s = config.settings;
    const theme = s.theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : s.theme;
    for (const el of [panel.el, bubble]) {
      if (!el) continue;
      el.classList.toggle('dark', theme === 'dark');
    }
    if (panel.el) {
      panel.el.style.setProperty('--st-font', (Number(s.fontSize) || 14) + 'px');
      if (!panel.dragged) panel.el.style.width = Math.max(300, Number(s.panelWidth) || 440) + 'px';
    }
  }

  function positionPanel(rect) {
    const el = panel.el;
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const w = el.offsetWidth || 440;
    const hgt = Math.min(el.offsetHeight || 320, vh * 0.7);
    let left = rect ? rect.left : (vw - w) / 2;
    let top = rect ? rect.bottom + 10 : vh * 0.15;
    if (rect && top + hgt > vh - 10) {
      const above = rect.top - 10 - hgt;
      top = above > 10 ? above : Math.max(10, vh - hgt - 10);
    }
    left = Math.max(10, Math.min(left, vw - w - 10));
    el.style.left = left + 'px';
    el.style.top = Math.max(10, top) + 'px';
  }

  function startDrag(e) {
    if (e.button !== 0 || e.target.closest('button, select')) return;
    e.preventDefault();
    const el = panel.el;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    const move = (ev) => {
      const vw = document.documentElement.clientWidth;
      const vh = document.documentElement.clientHeight;
      el.style.left = Math.max(0, Math.min(ev.clientX - dx, vw - 60)) + 'px';
      el.style.top = Math.max(0, Math.min(ev.clientY - dy, vh - 40)) + 'px';
    };
    const up = () => {
      window.removeEventListener('mousemove', move, true);
      window.removeEventListener('mouseup', up, true);
    };
    window.addEventListener('mousemove', move, true);
    window.addEventListener('mouseup', up, true);
  }

  function enabledModes() {
    return (config?.modes || []).filter((m) => m.enabled !== false);
  }

  function openPanel(info, modeId) {
    if (!config) return;
    const s = config.settings;
    let text = info.text;
    let truncated = false;
    const maxSel = Number(s.maxSelectionChars) || 6000;
    if (text.length > maxSel) {
      text = text.slice(0, maxSel);
      truncated = true;
    }
    const trimmed = text.trim();
    let context = (info.context || '').trim();
    if (context.replace(/…/g, '').trim().length <= trimmed.length * 1.2) context = '';

    stopAll();
    if (!panel.el || !panel.el.isConnected) buildPanel();
    panel.info = info;
    panel.vars = { text: trimmed, context, pageTitle: document.title, url: location.href };
    panel.results = new Map();
    panel.override = null;
    panel.dragged = false;
    panel.open = true;
    panel.stickBottom = true;

    const modes = enabledModes();
    let mid = modeId || (s.autoWordMode && ST.isWordLike(trimmed) && modes.some((m) => m.id === 'word') ? 'word' : s.defaultMode);
    if (!modes.some((m) => m.id === mid)) mid = modes[0]?.id;
    panel.modeId = mid;

    const src = panel.el.querySelector('.st-source');
    src.style.display = s.showSource ? '' : 'none';
    const srcText = panel.el.querySelector('.st-source-text');
    srcText.textContent = trimmed + (truncated ? `\n…（已截断至 ${maxSel} 字）` : '');
    srcText.classList.remove('expanded');
    panel.el.querySelector('.st-replace').style.display = info.editable ? '' : 'none';

    applyAppearance();
    renderModelSelect();
    renderTabs();
    panel.el.classList.add('show');
    positionPanel(info.rect);
    selectMode(mid);
    cssReady.then(() => requestAnimationFrame(() => panel.open && positionPanel(info.rect)));
  }

  function closePanel() {
    stopAll();
    panel.open = false;
    panel.el?.classList.remove('show');
    try { speechSynthesis.cancel(); } catch (_) { /* ignore */ }
  }

  function renderTabs() {
    const tabs = panel.el.querySelector('.st-tabs');
    tabs.innerHTML = '';
    for (const m of enabledModes()) {
      const b = h('button', { class: 'st-tab' + (m.id === panel.modeId ? ' active' : ''), 'data-id': m.id, title: m.name },
        h('span', { class: 'st-tab-icon' }, m.icon || '✨'), h('span', null, m.name));
      b.addEventListener('click', () => selectMode(m.id));
      tabs.append(b);
    }
  }

  function currentResolve() {
    const mode = ST.getMode(config, panel.modeId);
    return ST.resolveModel(config, mode, panel.override);
  }

  function renderModelSelect() {
    const sel = panel.el.querySelector('.st-model');
    sel.innerHTML = '';
    const { provider, model } = currentResolve();
    let found = false;
    for (const p of config.providers.filter((x) => x.enabled !== false)) {
      const models = [...new Set([p.defaultModel, ...(p.models || [])].filter(Boolean))];
      if (p.id === provider?.id && model && !models.includes(model)) models.unshift(model);
      const group = h('optgroup', { label: p.name });
      for (const m of models) {
        const value = JSON.stringify({ providerId: p.id, model: m });
        const selected = p.id === provider?.id && m === model;
        if (selected) found = true;
        group.append(h('option', { value, selected }, m));
      }
      if (!models.length) group.append(h('option', { value: '', disabled: true }, '（未设置模型）'));
      sel.append(group);
    }
    if (!found) sel.prepend(h('option', { value: '', selected: true, disabled: true }, provider ? '请选择模型' : '未配置服务商'));
  }

  function onModelChange(e) {
    if (!e.target.value) return;
    const v = JSON.parse(e.target.value);
    panel.override = v;
    // 同时记为全局默认
    config.settings.activeProviderId = v.providerId;
    config.settings.activeModel = v.model;
    chrome.storage.local.get('config').then(({ config: raw }) => {
      if (!raw) return;
      raw.settings = Object.assign({}, raw.settings, { activeProviderId: v.providerId, activeModel: v.model });
      chrome.storage.local.set({ config: raw });
    });
    // 用新模型重新生成当前功能
    const r = panel.results.get(panel.modeId);
    if (r && r.started) regenerate();
  }

  function getResult(modeId) {
    let r = panel.results.get(modeId);
    if (!r) {
      r = { conv: [], input: '', started: false, port: null };
      panel.results.set(modeId, r);
    }
    return r;
  }

  function selectMode(modeId) {
    panel.modeId = modeId;
    for (const t of panel.el.querySelectorAll('.st-tab')) t.classList.toggle('active', t.dataset.id === modeId);
    renderModelSelect();
    const mode = ST.getMode(config, modeId);
    const r = getResult(modeId);
    const input = panel.el.querySelector('.st-input');
    if (mode && !r.started) {
      if (mode.autoRun !== false) {
        startRun(modeId, []);
      } else {
        input.placeholder = '针对选中内容提问…（留空发送则直接解释）';
        setTimeout(() => input.focus(), 0);
      }
    }
    if (r.started) input.placeholder = '继续追问…（Enter 发送，Shift+Enter 换行）';
    panel.stickBottom = true;
    renderBody();
  }

  /* ---------- 运行 ---------- */
  function startRun(modeId, turns) {
    const r = getResult(modeId);
    r.started = true;
    const mode = ST.getMode(config, modeId);
    const msg = { role: 'assistant', content: '', reasoning: '', pending: true, error: '', meta: '' };
    r.conv.push(msg);
    let port;
    try {
      port = chrome.runtime.connect({ name: 'st-llm' });
    } catch (e) {
      msg.pending = false;
      msg.error = '扩展已更新或重新加载，请刷新页面后再试。';
      renderBody();
      return;
    }
    r.port = port;
    panel.ports.add(port);
    const finish = () => {
      msg.pending = false;
      panel.ports.delete(port);
      if (r.port === port) r.port = null;
      try { port.disconnect(); } catch (_) { /* ignore */ }
      scheduleRender(modeId, true);
    };
    port.onMessage.addListener((ev) => {
      switch (ev.type) {
        case 'meta':
          msg.meta = ev.model;
          break;
        case 'text':
          msg.content += ev.text;
          break;
        case 'reasoning':
          msg.reasoning += ev.text;
          break;
        case 'error':
          msg.error = ev.error;
          finish();
          return;
        case 'aborted':
          msg.stopped = true;
          finish();
          return;
        case 'done':
          finish();
          return;
      }
      scheduleRender(modeId);
    });
    port.onDisconnect.addListener(() => {
      if (msg.pending) {
        msg.pending = false;
        if (!msg.content && !msg.error) msg.error = '连接已断开';
        panel.ports.delete(port);
        scheduleRender(modeId, true);
      }
    });
    port.postMessage({
      type: 'run',
      modeId,
      vars: Object.assign({}, panel.vars, { input: r.input }),
      turns,
      override: panel.override
    });
    if (modeId === panel.modeId) renderBody();
    void mode;
  }

  function turnsFor(r) {
    // 第一条 user（初始输入）只用于展示，不作为追加轮次
    return r.conv
      .filter((m) => !m.initial && !m.pending && !m.error && m.content)
      .map((m) => ({ role: m.role, content: m.content }));
  }

  function sendInput() {
    if (!panel.open) return;
    const input = panel.el.querySelector('.st-input');
    const text = input.value.trim();
    const mode = ST.getMode(config, panel.modeId);
    const r = getResult(panel.modeId);
    if (r.port) return; // 正在生成
    if (!r.started) {
      // 首轮（如「对话」模式）：输入作为 {{input}} 变量
      r.input = text;
      if (text) r.conv.push({ role: 'user', content: text, initial: true });
      input.value = '';
      autoGrow(input);
      startRun(panel.modeId, []);
      input.placeholder = '继续追问…（Enter 发送，Shift+Enter 换行）';
      return;
    }
    if (!text) return;
    r.conv.push({ role: 'user', content: text });
    input.value = '';
    autoGrow(input);
    panel.stickBottom = true;
    startRun(panel.modeId, turnsFor(r));
    void mode;
  }

  function regenerate() {
    const r = getResult(panel.modeId);
    if (r.port) stopCurrent();
    // 移除最后一条助手回复（若有）
    const last = r.conv[r.conv.length - 1];
    if (last && last.role === 'assistant') r.conv.pop();
    if (!r.conv.length || r.conv.every((m) => m.initial)) {
      startRun(panel.modeId, []);
    } else {
      startRun(panel.modeId, turnsFor(r));
    }
  }

  function stopCurrent() {
    const r = panel.results.get(panel.modeId);
    if (r?.port) {
      try { r.port.postMessage({ type: 'abort' }); } catch (_) { /* ignore */ }
    }
  }

  function stopAll() {
    for (const p of panel.ports) {
      try { p.disconnect(); } catch (_) { /* ignore */ }
    }
    panel.ports.clear();
    for (const r of panel.results.values()) {
      r.port = null;
      for (const m of r.conv) if (m.pending) { m.pending = false; m.stopped = true; }
    }
  }

  /* ---------- 渲染 ---------- */
  let renderQueued = false;
  function scheduleRender(modeId, now) {
    if (!panel.open || modeId !== panel.modeId) return;
    if (now) {
      renderBody();
      return;
    }
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      renderBody();
    });
  }

  function renderBody() {
    if (!panel.el) return;
    const body = panel.el.querySelector('.st-body');
    const r = getResult(panel.modeId);
    const mode = ST.getMode(config, panel.modeId);
    body.innerHTML = '';
    if (!r.conv.length) {
      body.append(h('div', { class: 'st-empty' },
        mode && mode.autoRun === false ? `在下方输入你的问题，或直接按 Enter 让 AI 解释选中内容。` : '准备中…'));
    }
    for (const m of r.conv) {
      if (m.role === 'user') {
        body.append(h('div', { class: 'st-msg st-user' }, h('div', { class: 'st-bubble-user' }, m.content)));
        continue;
      }
      const wrap = h('div', { class: 'st-msg st-assistant' });
      if (m.reasoning && config.settings.showReasoning) {
        const det = h('details', { class: 'st-reasoning' },
          h('summary', null, m.pending && !m.content ? '思考中…' : '思考过程'),
          h('div', { class: 'st-reasoning-text' }, m.reasoning));
        // 生成正文前展开，正文开始后自动收起；用户手动切换后保持其选择
        det.open = m.reasoningOpen != null ? m.reasoningOpen : m.pending && !m.content;
        det.querySelector('summary').addEventListener('click', () => (m.reasoningOpen = !det.open));
        wrap.append(det);
      }
      if (m.content) wrap.append(h('div', { class: 'st-md', html: MD.render(m.content) }));
      if (m.pending && !m.content) wrap.append(h('div', { class: 'st-loading' }, h('i'), h('i'), h('i')));
      else if (m.pending) wrap.lastChild?.classList.add('st-cursor');
      if (m.error) wrap.append(h('div', { class: 'st-error' }, m.error));
      if (m.stopped && !m.error) wrap.append(h('div', { class: 'st-note' }, '已停止'));
      body.append(wrap);
    }
    const last = r.conv[r.conv.length - 1];
    const streaming = !!r.port;
    panel.el.querySelector('.st-stop').style.display = streaming ? '' : 'none';
    panel.el.querySelector('.st-retry').style.display = !streaming && r.started ? '' : 'none';
    panel.el.querySelector('.st-copy').style.display = last && last.role === 'assistant' && last.content ? '' : 'none';
    panel.el.querySelector('.st-meta').textContent = last?.meta || '';
    panel.el.querySelector('.st-send').disabled = streaming;
    if (panel.stickBottom !== false) body.scrollTop = body.scrollHeight;
  }

  /* ---------- 操作 ---------- */
  function lastAnswer() {
    const r = panel.results.get(panel.modeId);
    const last = r && [...r.conv].reverse().find((m) => m.role === 'assistant' && m.content);
    return last ? last.content.trim() : '';
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      const ta = h('textarea', { style: 'position:fixed;left:-9999px' });
      ta.value = text;
      root.append(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  }

  async function copyResult() {
    const t = lastAnswer();
    if (!t) return;
    const ok = await copyText(t);
    toast(ok ? '已复制' : '复制失败');
  }

  function replaceSelection() {
    const t = lastAnswer();
    const ed = panel.info?.editable;
    if (!t || !ed) return;
    try {
      if (ed.el) {
        ed.el.focus();
        ed.el.setSelectionRange(ed.start, ed.end);
        if (!document.execCommand('insertText', false, t)) {
          ed.el.setRangeText(t, ed.start, ed.end, 'end');
          ed.el.dispatchEvent(new Event('input', { bubbles: true }));
        }
      } else if (ed.range) {
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(ed.range);
        if (!document.execCommand('insertText', false, t)) {
          ed.range.deleteContents();
          ed.range.insertNode(document.createTextNode(t));
        }
      }
      toast('已替换');
      closePanel();
    } catch (e) {
      toast('替换失败：' + e.message);
    }
  }

  function guessLang(text) {
    if (/[぀-ヿ]/.test(text)) return 'ja-JP';
    if (/[가-힯]/.test(text)) return 'ko-KR';
    if (/[一-鿿]/.test(text)) return 'zh-CN';
    if (/[Ѐ-ӿ]/.test(text)) return 'ru-RU';
    if (/[àâçéèêëîïôûùüÿœæ]/i.test(text)) return 'fr-FR';
    if (/[äöüß]/i.test(text)) return 'de-DE';
    if (/[ñ¿¡áíóú]/i.test(text)) return 'es-ES';
    return 'en-US';
  }

  function speak(text) {
    if (!text || !('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.slice(0, 1000));
    u.lang = guessLang(text);
    const voice = speechSynthesis.getVoices().find((v) => v.lang === u.lang) || speechSynthesis.getVoices().find((v) => v.lang.startsWith(u.lang.slice(0, 2)));
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  }

  let toastTimer = null;
  function toast(text) {
    ensureRoot();
    let t = root.querySelector('.st-toast');
    if (!t) {
      t = h('div', { class: 'st-toast' });
      root.append(t);
    }
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1600);
  }

  /* ================= 全局事件 ================= */
  document.addEventListener(
    'mousedown',
    (e) => {
      if (inOurUI(e)) return;
      hideBubble();
      if (panel.open && !panel.pinned) closePanel();
    },
    true
  );

  document.addEventListener(
    'mouseup',
    (e) => {
      if (e.button !== 0 || inOurUI(e) || !config) return;
      const s = config.settings;
      if (s.triggerMode === 'off' || isBlacklisted()) return;
      if (s.triggerMode === 'modifier' && !e[s.modifierKey + 'Key']) return;
      const x = e.clientX;
      const y = e.clientY;
      setTimeout(() => {
        const info = getSelectionInfo();
        if (!info) return;
        if (s.triggerMode === 'icon') showBubble(x, y, info);
        else openPanel(info);
      }, 10);
    },
    true
  );

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      hideBubble();
      if (panel.open) closePanel();
    }
  }, true);

  document.addEventListener('selectionchange', () => {
    if (!bubble || !bubble.classList.contains('show')) return;
    const sel = window.getSelection();
    const ae = deepActiveElement();
    const inField = ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT') && ae.selectionEnd > ae.selectionStart;
    if ((!sel || sel.isCollapsed) && !inField) hideBubble();
  });

  window.addEventListener('scroll', hideBubble, { passive: true, capture: true });

  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyAppearance);

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type !== 'open-panel' || !config) return;
    let info = getSelectionInfo();
    if (msg.text) {
      // 右键菜单传入的文本优先；若与当前选区一致，则保留选区上下文
      if (!info || info.text.trim() !== msg.text.trim()) {
        info = { text: msg.text, context: '', rect: info?.rect || null, editable: null };
      }
    }
    if (!info) {
      const ae = document.activeElement;
      if (msg.fromShortcut && isTop && !(ae && (ae.tagName === 'IFRAME' || ae.tagName === 'FRAME'))) toast('请先选中要处理的文本');
      return;
    }
    hideBubble();
    openPanel(info, msg.modeId);
  });
})();
