/*
 * 各服务商的流式对话适配器（运行在 service worker 中）。
 * streamChat() 产出事件：{ type: 'text' | 'reasoning', text }
 */
(function (g) {
  'use strict';

  const joinUrl = (base, path) => String(base || '').trim().replace(/\/+$/, '') + path;

  function parseJSON(s, fallback) {
    if (!s || !String(s).trim()) return fallback;
    try {
      return JSON.parse(s);
    } catch (e) {
      throw new Error('高级参数 JSON 格式错误：' + e.message);
    }
  }

  async function ensureOk(res, provider) {
    if (res.ok) return;
    let msg = '';
    try {
      msg = await res.text();
      const j = JSON.parse(msg);
      const e = j.error || j;
      msg = (typeof e === 'string' ? e : e.message || e.error || JSON.stringify(e)) || msg;
    } catch (_) {
      /* 保持原文本 */
    }
    let hint = '';
    if (provider.type === 'ollama' && res.status === 403) {
      hint = '\n提示：Ollama 拒绝了来自扩展的请求，请设置环境变量 OLLAMA_ORIGINS="chrome-extension://*" 后重启 Ollama。';
    } else if (res.status === 401 || res.status === 403) {
      hint = '\n提示：请检查 API Key 是否正确、是否有该模型的权限。';
    } else if (res.status === 404) {
      hint = '\n提示：请检查 Base URL 与模型名称是否正确。';
    }
    throw new Error(`HTTP ${res.status}: ${String(msg).slice(0, 600)}${hint}`);
  }

  async function* readLines(res) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).replace(/\r$/, '');
          buf = buf.slice(idx + 1);
          yield line;
        }
      }
      buf += dec.decode();
      if (buf.trim()) yield buf;
    } finally {
      try { reader.releaseLock(); } catch (_) { /* ignore */ }
    }
  }

  async function* sseJSON(res) {
    for await (const line of readLines(res)) {
      if (!line.startsWith('data:')) continue;
      const d = line.slice(5).trim();
      if (!d) continue;
      if (d === '[DONE]') return;
      let j;
      try {
        j = JSON.parse(d);
      } catch (_) {
        continue;
      }
      yield j;
    }
  }

  function commonHeaders(p) {
    return Object.assign({ 'Content-Type': 'application/json' }, parseJSON(p.extraHeaders, {}));
  }

  /* ---------------- OpenAI 兼容 ---------------- */
  async function* openaiStream(p, model, messages, opts, signal) {
    const headers = commonHeaders(p);
    if (p.apiKey) headers.Authorization = 'Bearer ' + p.apiKey;
    if (p.preset === 'openrouter') {
      headers['HTTP-Referer'] = 'https://github.com/';
      headers['X-Title'] = 'AI Selection Assistant';
    }
    const body = { model, messages, stream: true };
    if (opts.temperature != null) body.temperature = opts.temperature;
    Object.assign(body, parseJSON(p.extraBody, {}));
    const res = await fetch(joinUrl(p.baseUrl, '/chat/completions'), { method: 'POST', headers, body: JSON.stringify(body), signal });
    await ensureOk(res, p);
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      // 部分服务不支持流式，直接返回整段
      const j = await res.json();
      const m = j.choices?.[0]?.message || {};
      if (m.reasoning_content) yield { type: 'reasoning', text: m.reasoning_content };
      if (m.content) yield { type: 'text', text: m.content };
      return;
    }
    for await (const j of sseJSON(res)) {
      if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
      const delta = j.choices?.[0]?.delta;
      if (!delta) continue;
      const r = delta.reasoning_content ?? delta.reasoning;
      if (r) yield { type: 'reasoning', text: r };
      if (delta.content) yield { type: 'text', text: delta.content };
    }
  }

  /* ---------------- Anthropic ---------------- */
  async function* anthropicStream(p, model, messages, opts, signal) {
    const headers = commonHeaders(p);
    headers['x-api-key'] = p.apiKey || '';
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const body = {
      model,
      max_tokens: Number(p.maxTokens) || 4096,
      messages: messages.filter((m) => m.role !== 'system'),
      stream: true
    };
    if (system) body.system = system;
    if (opts.temperature != null) body.temperature = opts.temperature;
    Object.assign(body, parseJSON(p.extraBody, {}));
    const res = await fetch(joinUrl(p.baseUrl, '/v1/messages'), { method: 'POST', headers, body: JSON.stringify(body), signal });
    await ensureOk(res, p);
    for await (const j of sseJSON(res)) {
      if (j.type === 'error') throw new Error(j.error?.message || 'Anthropic 返回错误');
      if (j.type === 'content_block_delta') {
        if (j.delta?.type === 'text_delta') yield { type: 'text', text: j.delta.text };
        else if (j.delta?.type === 'thinking_delta') yield { type: 'reasoning', text: j.delta.thinking };
      }
    }
  }

  /* ---------------- Gemini ---------------- */
  async function* geminiStream(p, model, messages, opts, signal) {
    const headers = commonHeaders(p);
    headers['x-goog-api-key'] = p.apiKey || '';
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const body = {
      contents: messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: {}
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    if (opts.temperature != null) body.generationConfig.temperature = opts.temperature;
    Object.assign(body, parseJSON(p.extraBody, {}));
    const url = joinUrl(p.baseUrl, `/v1beta/models/${encodeURIComponent(model.replace(/^models\//, ''))}:streamGenerateContent?alt=sse`);
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
    await ensureOk(res, p);
    for await (const j of sseJSON(res)) {
      if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
      const parts = j.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        if (!part.text) continue;
        yield { type: part.thought ? 'reasoning' : 'text', text: part.text };
      }
      const block = j.promptFeedback?.blockReason;
      if (block) throw new Error('Gemini 拒绝了请求：' + block);
    }
  }

  /* ---------------- Ollama ---------------- */
  async function* ollamaStream(p, model, messages, opts, signal) {
    const body = { model, messages, stream: true };
    if (opts.temperature != null) body.options = { temperature: opts.temperature };
    const extra = parseJSON(p.extraBody, {});
    if (extra.options && body.options) extra.options = Object.assign({}, body.options, extra.options);
    Object.assign(body, extra);
    const headers = commonHeaders(p);
    if (p.apiKey) headers.Authorization = 'Bearer ' + p.apiKey;
    const res = await fetch(joinUrl(p.baseUrl, '/api/chat'), { method: 'POST', headers, body: JSON.stringify(body), signal });
    await ensureOk(res, p);
    for await (const line of readLines(res)) {
      if (!line.trim()) continue;
      let j;
      try {
        j = JSON.parse(line);
      } catch (_) {
        continue;
      }
      if (j.error) throw new Error(j.error);
      if (j.message?.thinking) yield { type: 'reasoning', text: j.message.thinking };
      if (j.message?.content) yield { type: 'text', text: j.message.content };
      if (j.done) return;
    }
  }

  /* ---------------- <think> 标签拆分（适配 DeepSeek-R1 / QwQ 等本地推理模型） ---------------- */
  function createThinkSplitter() {
    const OPEN = '<think>';
    const CLOSE = '</think>';
    let inThink = false;
    let buf = '';
    let sawText = false;
    // 若流的开头是 <think>，或首段文字出现 </think>，则进入思考模式
    return {
      push(text) {
        buf += text;
        const out = [];
        while (buf) {
          if (!inThink) {
            if (!sawText) {
              const trimmed = buf.replace(/^\s+/, '');
              if (trimmed.startsWith(OPEN)) {
                inThink = true;
                buf = trimmed.slice(OPEN.length);
                continue;
              }
              if (OPEN.startsWith(trimmed)) break; // 可能是不完整的开标签
            }
            sawText = true;
            out.push({ type: 'text', text: buf });
            buf = '';
          } else {
            const idx = buf.indexOf(CLOSE);
            if (idx >= 0) {
              if (idx) out.push({ type: 'reasoning', text: buf.slice(0, idx) });
              buf = buf.slice(idx + CLOSE.length).replace(/^\s+/, '');
              inThink = false;
              sawText = !!buf;
              continue;
            }
            // 保留可能是闭合标签前缀的尾部
            let keep = 0;
            for (let k = Math.min(CLOSE.length - 1, buf.length); k > 0; k--) {
              if (CLOSE.startsWith(buf.slice(-k))) {
                keep = k;
                break;
              }
            }
            const emit = buf.slice(0, buf.length - keep);
            if (emit) out.push({ type: 'reasoning', text: emit });
            buf = buf.slice(buf.length - keep);
            break;
          }
        }
        return out;
      },
      flush() {
        const rest = buf;
        buf = '';
        return rest ? [{ type: inThink ? 'reasoning' : 'text', text: rest }] : [];
      }
    };
  }

  const STREAMERS = { openai: openaiStream, anthropic: anthropicStream, gemini: geminiStream, ollama: ollamaStream };

  async function* streamChat(provider, model, messages, opts, signal) {
    const fn = STREAMERS[provider.type] || openaiStream;
    const splitter = createThinkSplitter();
    for await (const ev of fn(provider, model, messages, opts || {}, signal)) {
      if (ev.type === 'text') {
        for (const e of splitter.push(ev.text)) yield e;
      } else {
        yield ev;
      }
    }
    for (const e of splitter.flush()) yield e;
  }

  /* ---------------- 获取模型列表 ---------------- */
  async function listModels(p) {
    let res, j;
    const headers = parseJSON(p.extraHeaders, {});
    switch (p.type) {
      case 'ollama':
        res = await fetch(joinUrl(p.baseUrl, '/api/tags'), { headers });
        await ensureOk(res, p);
        j = await res.json();
        return (j.models || []).map((m) => m.name || m.model).filter(Boolean).sort();
      case 'anthropic':
        res = await fetch(joinUrl(p.baseUrl, '/v1/models?limit=1000'), {
          headers: Object.assign(headers, {
            'x-api-key': p.apiKey || '',
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true'
          })
        });
        await ensureOk(res, p);
        j = await res.json();
        return (j.data || []).map((m) => m.id);
      case 'gemini':
        res = await fetch(joinUrl(p.baseUrl, '/v1beta/models?pageSize=1000'), { headers: Object.assign(headers, { 'x-goog-api-key': p.apiKey || '' }) });
        await ensureOk(res, p);
        j = await res.json();
        return (j.models || [])
          .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
          .map((m) => String(m.name).replace(/^models\//, ''))
          .sort();
      default:
        if (p.apiKey) headers.Authorization = 'Bearer ' + p.apiKey;
        res = await fetch(joinUrl(p.baseUrl, '/models'), { headers });
        await ensureOk(res, p);
        j = await res.json();
        return (j.data || j.models || []).map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean).sort();
    }
  }

  g.STProviders = { streamChat, listModels, createThinkSplitter };
})(globalThis);
