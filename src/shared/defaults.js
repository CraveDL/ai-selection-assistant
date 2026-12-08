/*
 * 共享的默认配置、预设与工具函数。
 * 以经典脚本方式加载（content script / service worker importScripts / 页面 <script>），
 * 通过 globalThis.ST 暴露。
 */
(function (g) {
  'use strict';
  if (g.ST) return;

  /* ---------------- 服务商预设 ---------------- */
  // type: openai = OpenAI 兼容接口（/chat/completions），anthropic / gemini / ollama 为原生接口
  const PROVIDER_PRESETS = [
    { preset: 'openai', name: 'OpenAI', type: 'openai', baseUrl: 'https://api.openai.com/v1', needKey: true, models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini'] },
    { preset: 'anthropic', name: 'Anthropic Claude', type: 'anthropic', baseUrl: 'https://api.anthropic.com', needKey: true, models: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'] },
    { preset: 'gemini', name: 'Google Gemini', type: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', needKey: true, models: ['gemini-2.5-flash', 'gemini-2.5-pro'] },
    { preset: 'deepseek', name: 'DeepSeek', type: 'openai', baseUrl: 'https://api.deepseek.com/v1', needKey: true, models: ['deepseek-chat', 'deepseek-reasoner'] },
    { preset: 'openrouter', name: 'OpenRouter', type: 'openai', baseUrl: 'https://openrouter.ai/api/v1', needKey: true, models: [] },
    { preset: 'groq', name: 'Groq', type: 'openai', baseUrl: 'https://api.groq.com/openai/v1', needKey: true, models: [] },
    { preset: 'mistral', name: 'Mistral', type: 'openai', baseUrl: 'https://api.mistral.ai/v1', needKey: true, models: ['mistral-small-latest', 'mistral-large-latest'] },
    { preset: 'xai', name: 'xAI Grok', type: 'openai', baseUrl: 'https://api.x.ai/v1', needKey: true, models: [] },
    { preset: 'siliconflow', name: '硅基流动 SiliconFlow', type: 'openai', baseUrl: 'https://api.siliconflow.cn/v1', needKey: true, models: ['Qwen/Qwen2.5-7B-Instruct', 'deepseek-ai/DeepSeek-V3'] },
    { preset: 'dashscope', name: '阿里云百炼 / 通义千问', type: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', needKey: true, models: ['qwen-plus', 'qwen-turbo', 'qwen-max'] },
    { preset: 'moonshot', name: 'Moonshot / Kimi', type: 'openai', baseUrl: 'https://api.moonshot.cn/v1', needKey: true, models: [] },
    { preset: 'zhipu', name: '智谱 GLM', type: 'openai', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', needKey: true, models: ['glm-4-flash', 'glm-4-plus'] },
    { preset: 'ollama', name: 'Ollama（本地）', type: 'ollama', baseUrl: 'http://127.0.0.1:11434', needKey: false, models: [] },
    { preset: 'llamacpp', name: 'llama.cpp server（本地）', type: 'openai', baseUrl: 'http://127.0.0.1:8080/v1', needKey: false, models: ['default'] },
    { preset: 'lmstudio', name: 'LM Studio（本地）', type: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', needKey: false, models: [] },
    { preset: 'vllm', name: 'vLLM / SGLang（本地）', type: 'openai', baseUrl: 'http://127.0.0.1:8000/v1', needKey: false, models: [] },
    { preset: 'custom', name: '自定义（OpenAI 兼容）', type: 'openai', baseUrl: 'https://', needKey: false, models: [] }
  ];

  const PROVIDER_TYPES = [
    { id: 'openai', name: 'OpenAI 兼容（/chat/completions）' },
    { id: 'anthropic', name: 'Anthropic 原生（/v1/messages）' },
    { id: 'gemini', name: 'Google Gemini 原生' },
    { id: 'ollama', name: 'Ollama 原生（/api/chat）' }
  ];

  /* ---------------- 内置功能（模式）与 Prompt ---------------- */
  const BUILTIN_MODES = [
    {
      id: 'translate',
      builtin: true,
      name: '翻译',
      icon: '🌐',
      enabled: true,
      autoRun: true,
      systemPrompt:
`You are a professional translation engine.
Translate the user's text into {{targetLang}}. If the text is already in {{targetLang}}, translate it into {{secondLang}} instead.
Rules:
- Preserve the original meaning, tone and formatting (line breaks, Markdown, lists).
- Keep proper nouns, code, URLs and numbers unchanged when appropriate.
- Use the context (if given) only to disambiguate; translate ONLY the text inside <text>.
- Output ONLY the translation. No explanations, no notes, no quotes, no tags.`,
      userTemplate:
`{{#context}}<context>
{{context}}
</context>

{{/context}}<text>
{{text}}
</text>`
    },
    {
      id: 'explain',
      builtin: true,
      name: '语法语义',
      icon: '🧩',
      enabled: true,
      autoRun: true,
      systemPrompt:
`You are an expert linguist and patient language teacher. The learner's native language is {{targetLang}}.
Analyze the text the learner selected and reply in {{targetLang}}, using Markdown with section headings written in {{targetLang}}:
1. Translation — a natural, faithful translation.
2. Sentence structure — break the sentence down: main clause, subordinate clauses, phrases; identify subject / predicate / object / modifiers. Use a short indented outline.
3. Grammar points — tenses, voice, mood, non-finite verbs, special constructions (inversion, ellipsis, emphasis, etc.), each with a one-line explanation.
4. Key words & expressions — meaning in THIS context, nuance, collocations.
5. Semantics & nuance — implied meaning, tone, rhetorical devices, idioms or cultural background, using the surrounding context when provided.
Be precise and concise. Omit sections that do not apply. If the text is in {{targetLang}}, analyze it the same way and give the translation in {{secondLang}}.`,
      userTemplate:
`Text to analyze:
"""
{{text}}
"""
{{#context}}
Surrounding context (for reference):
"""
{{context}}
"""
{{/context}}`
    },
    {
      id: 'word',
      builtin: true,
      name: '单词',
      icon: '📖',
      enabled: true,
      autoRun: true,
      systemPrompt:
`You are a bilingual learner's dictionary. The user's native language is {{targetLang}}. Reply in {{targetLang}} using concise Markdown:

**headword** /pronunciation/ — give IPA (US and UK if they differ) for English; pinyin, kana or romanization for other languages.

- **Parts of speech & definitions**: numbered, most common first, each with a {{targetLang}} gloss.
- **In this context**: the exact meaning in the given context (only if context is provided) — make it stand out.
- **Examples**: 2–3 natural sentences with translations.
- **Collocations / phrases**: common ones.
- **Synonyms / antonyms**: with a brief note on nuance differences.
- **Forms**: inflections or derived words.
- **Etymology / memory tip**: one line.

If the input is a phrase or idiom, explain it as a whole. If the word is in {{targetLang}}, explain it and give equivalents in {{secondLang}}.`,
      userTemplate:
`Word / phrase: {{text}}{{#context}}
Context: {{context}}{{/context}}`
    },
    {
      id: 'rewrite',
      builtin: true,
      name: '改写',
      icon: '✍️',
      enabled: true,
      autoRun: true,
      systemPrompt:
`You are a skilled writing editor. Rewrite the user's text in its ORIGINAL language (do not translate the rewrites). Reply in Markdown:
1. **Corrections** — fix grammar, spelling and punctuation with minimal edits, then list each change with a short reason written in {{targetLang}}. If there are no errors, say so.
2. **Polished** — more natural and fluent, same meaning.
3. **Formal** — suitable for professional or academic writing.
4. **Casual** — conversational.
5. **Concise** — as short as possible without losing meaning.
Keep all section labels and explanations in {{targetLang}}; keep rewritten text in the original language.`,
      userTemplate: `{{text}}`
    },
    {
      id: 'chat',
      builtin: true,
      name: '对话',
      icon: '💬',
      enabled: true,
      autoRun: false,
      systemPrompt:
`You are a knowledgeable, helpful assistant. The user selected some text on the web page "{{pageTitle}}" ({{url}}) and wants to discuss it.
Answer in {{targetLang}} unless the user asks otherwise. Be accurate and concise, and use Markdown when helpful.`,
      userTemplate:
`Selected text:
"""
{{text}}
"""
{{#context}}
Surrounding context:
"""
{{context}}
"""
{{/context}}
{{#input}}{{input}}{{/input}}{{^input}}请简要解释这段内容的要点。{{/input}}`
    }
  ];

  const LANGUAGES = [
    '简体中文', '繁體中文', 'English', '日本語', '한국어', 'Français', 'Deutsch', 'Español',
    'Português', 'Italiano', 'Русский', 'العربية', 'ไทย', 'Tiếng Việt', 'Bahasa Indonesia'
  ];

  const DEFAULT_SETTINGS = {
    targetLang: '简体中文',
    secondLang: 'English',
    triggerMode: 'icon',          // icon | auto | modifier | off
    modifierKey: 'alt',           // alt | ctrl | shift | meta
    defaultMode: 'translate',
    autoWordMode: true,           // 选中单个单词时自动切换到「单词」
    activeProviderId: '',
    activeModel: '',
    theme: 'auto',                // auto | light | dark
    fontSize: 14,
    panelWidth: 440,
    maxContextChars: 600,
    maxSelectionChars: 6000,
    showReasoning: true,
    showSource: true,
    blacklist: ''
  };

  /* ---------------- 工具函数 ---------------- */
  function uid(prefix) {
    return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  }

  function clone(o) {
    return JSON.parse(JSON.stringify(o));
  }

  function makeProvider(presetId) {
    const p = PROVIDER_PRESETS.find((x) => x.preset === presetId) || PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1];
    return {
      id: uid('prov'),
      preset: p.preset,
      name: p.name,
      type: p.type,
      baseUrl: p.baseUrl,
      apiKey: '',
      models: p.models.slice(),
      defaultModel: p.models[0] || '',
      enabled: true,
      temperature: null,
      maxTokens: 4096,
      extraHeaders: '',
      extraBody: ''
    };
  }

  function defaultConfig() {
    const ollama = makeProvider('ollama');
    return {
      version: 1,
      providers: [ollama],
      modes: clone(BUILTIN_MODES),
      settings: Object.assign({}, DEFAULT_SETTINGS, { activeProviderId: ollama.id })
    };
  }

  function normalizeConfig(c) {
    if (!c || typeof c !== 'object') return defaultConfig();
    const out = {
      version: 1,
      providers: Array.isArray(c.providers) ? c.providers : [],
      modes: Array.isArray(c.modes) && c.modes.length ? c.modes : clone(BUILTIN_MODES),
      settings: Object.assign({}, DEFAULT_SETTINGS, c.settings || {})
    };
    out.providers = out.providers.map((p) => Object.assign(makeProvider(p.preset || 'custom'), { models: [] }, p));
    out.modes = out.modes.map((m) => Object.assign({ enabled: true, autoRun: true, icon: '✨', systemPrompt: '', userTemplate: '{{text}}' }, m));
    return out;
  }

  async function loadConfig() {
    const { config } = await chrome.storage.local.get('config');
    return config ? normalizeConfig(config) : defaultConfig();
  }

  async function saveConfig(config) {
    await chrome.storage.local.set({ config });
  }

  /**
   * 模板渲染：
   *   {{var}}                   替换变量
   *   {{#var}}...{{/var}}       var 非空时输出
   *   {{^var}}...{{/var}}       var 为空时输出
   */
  function renderTemplate(tpl, vars) {
    let s = String(tpl || '');
    s = s.replace(/\{\{([#^])\s*(\w+)\s*\}\}([\s\S]*?)\{\{\/\s*\2\s*\}\}/g, (_, kind, name, inner) => {
      const v = vars[name];
      const has = v != null && String(v).trim() !== '';
      return (kind === '#') === has ? inner : '';
    });
    s = s.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, name) => (name in vars ? String(vars[name] ?? '') : m));
    return s;
  }

  function getMode(config, modeId) {
    return config.modes.find((m) => m.id === modeId) || null;
  }

  /** 确定使用的服务商与模型：本次覆盖 > 功能覆盖 > 全局 */
  function resolveModel(config, mode, override) {
    const providers = config.providers.filter((p) => p.enabled !== false);
    const pick = (pid, model) => {
      const p = providers.find((x) => x.id === pid);
      if (!p) return null;
      return { provider: p, model: model || p.defaultModel || p.models[0] || '' };
    };
    return (
      (override && override.providerId && pick(override.providerId, override.model)) ||
      (mode && mode.providerId && pick(mode.providerId, mode.model)) ||
      pick(config.settings.activeProviderId, config.settings.activeModel) ||
      (providers[0] ? { provider: providers[0], model: providers[0].defaultModel || providers[0].models[0] || '' } : { provider: null, model: '' })
    );
  }

  function buildVars(config, vars) {
    const s = config.settings;
    return Object.assign(
      { targetLang: s.targetLang, secondLang: s.secondLang, text: '', context: '', input: '', pageTitle: '', url: '', date: new Date().toISOString().slice(0, 10) },
      vars || {}
    );
  }

  /** 生成发送给模型的消息列表 */
  function buildMessages(config, mode, vars, turns) {
    const v = buildVars(config, vars);
    const messages = [];
    const sys = renderTemplate(mode.systemPrompt, v).trim();
    if (sys) messages.push({ role: 'system', content: sys });
    messages.push({ role: 'user', content: renderTemplate(mode.userTemplate || '{{text}}', v).trim() || v.text });
    for (const t of turns || []) {
      if ((t.role === 'user' || t.role === 'assistant') && t.content) messages.push({ role: t.role, content: t.content });
    }
    return messages;
  }

  /** 粗略判断是否为单个单词 / 短词组 */
  function isWordLike(text) {
    const t = String(text || '').trim();
    if (!t || t.length > 40 || /[\n\r]/.test(t)) return false;
    if (/[぀-ヿ㐀-鿿가-힯]/.test(t)) return t.length <= 4 && !/[，。！？、,.!?]/.test(t);
    const words = t.split(/\s+/);
    return words.length <= 2 && /^[\p{L}\p{M}'’\-]+(\s[\p{L}\p{M}'’\-]+)?$/u.test(t);
  }

  g.ST = {
    PROVIDER_PRESETS,
    PROVIDER_TYPES,
    BUILTIN_MODES,
    LANGUAGES,
    DEFAULT_SETTINGS,
    uid,
    clone,
    makeProvider,
    defaultConfig,
    normalizeConfig,
    loadConfig,
    saveConfig,
    renderTemplate,
    getMode,
    resolveModel,
    buildVars,
    buildMessages,
    isWordLike
  };
})(globalThis);
