/* 设置页 */
(async () => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const h = (tag, attrs, ...children) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) if (c != null) el.append(c);
    return el;
  };

  let config = await ST.loadConfig();
  {
    const { config: stored } = await chrome.storage.local.get('config');
    if (!stored) await ST.saveConfig(config);
  }
  let selProviderId = config.providers[0]?.id || null;
  let selModeId = config.modes[0]?.id || null;
  const fetchedModels = {}; // providerId -> string[]

  /* ---------------- 保存 ---------------- */
  let saveTimer = null;
  let lastSaved = JSON.stringify(config);
  function save(immediate) {
    clearTimeout(saveTimer);
    const run = async () => {
      lastSaved = JSON.stringify(config);
      await ST.saveConfig(config);
      const el = $('#saveState');
      el.textContent = '✓ 已自动保存';
      clearTimeout(el._t);
      el._t = setTimeout(() => (el.textContent = ''), 1500);
    };
    if (immediate) run();
    else saveTimer = setTimeout(run, 350);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.config) return;
    const nv = JSON.stringify(changes.config.newValue);
    if (nv === lastSaved) return;
    // 外部修改（如在面板中切换了模型）
    config = ST.normalizeConfig(changes.config.newValue);
    lastSaved = nv;
    renderProviderList();
    renderModeList();
    if (!document.activeElement || document.activeElement === document.body) renderGeneral();
  });

  /* ---------------- 标签页 ---------------- */
  function showTab(name) {
    for (const t of document.querySelectorAll('.tab')) t.classList.toggle('active', t.id === 'tab-' + name);
    for (const a of document.querySelectorAll('nav a')) a.classList.toggle('active', a.dataset.tab === name);
  }
  window.addEventListener('hashchange', () => showTab(location.hash.slice(1) || 'providers'));
  showTab(location.hash.slice(1) || 'providers');

  /* ---------------- 通用字段组件 ---------------- */
  function field(label, control, hint) {
    return h('div', { class: 'field' }, h('label', null, label), control, hint ? h('div', { class: 'hint' }, hint) : null);
  }
  function bindInput(el, obj, key, opts = {}) {
    const ev = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (opts.number) v = v === '' ? null : Number(v);
      obj[key] = v;
      opts.onChange?.(v);
      save();
    });
    return el;
  }
  function textInput(obj, key, attrs = {}, opts) {
    return bindInput(h('input', Object.assign({ type: 'text', value: obj[key] ?? '' }, attrs)), obj, key, opts);
  }
  function numInput(obj, key, attrs = {}, opts = {}) {
    return bindInput(h('input', Object.assign({ type: 'number', value: obj[key] ?? '' }, attrs)), obj, key, Object.assign({ number: true }, opts));
  }
  function checkbox(obj, key, label, opts) {
    const c = bindInput(h('input', { type: 'checkbox', checked: obj[key] !== false }), obj, key, opts);
    return h('label', { class: 'check' }, c, label);
  }
  function select(obj, key, options, opts) {
    const s = h('select');
    for (const [v, t] of options) s.append(h('option', { value: v }, t));
    s.value = obj[key] ?? '';
    return bindInput(s, obj, key, opts);
  }
  function setResult(el, kind, text) {
    el.className = 'result ' + kind;
    el.textContent = text;
  }

  /* ================= 服务商 ================= */
  const presetSel = $('#presetSelect');
  for (const p of ST.PROVIDER_PRESETS) presetSel.append(h('option', { value: p.preset }, p.name));

  $('#addProvider').addEventListener('click', () => {
    const p = ST.makeProvider(presetSel.value);
    config.providers.push(p);
    if (!config.settings.activeProviderId || !config.providers.some((x) => x.id === config.settings.activeProviderId)) {
      config.settings.activeProviderId = p.id;
    }
    selProviderId = p.id;
    save(true);
    renderProviderList();
    renderProviderEditor();
  });

  function renderProviderList() {
    const list = $('#providerList');
    list.innerHTML = '';
    if (!config.providers.length) list.append(h('div', { class: 'empty' }, '还没有服务商'));
    for (const p of config.providers) {
      const isDefault = p.id === config.settings.activeProviderId;
      const item = h('div', { class: 'list-item' + (p.id === selProviderId ? ' active' : '') + (p.enabled === false ? ' disabled' : '') },
        h('div', { class: 'grow' },
          h('div', { class: 'name' }, p.name || '(未命名)'),
          h('div', { class: 'sub' }, (p.defaultModel || '未选择模型') + ' · ' + p.type)),
        isDefault ? h('span', { class: 'badge' }, '默认') : null);
      item.addEventListener('click', () => {
        selProviderId = p.id;
        renderProviderList();
        renderProviderEditor();
      });
      list.append(item);
    }
  }

  function renderProviderEditor() {
    const ed = $('#providerEditor');
    ed.innerHTML = '';
    const p = config.providers.find((x) => x.id === selProviderId);
    if (!p) {
      ed.append(h('div', { class: 'empty' }, '从左侧选择或添加一个服务商'));
      return;
    }
    const preset = ST.PROVIDER_PRESETS.find((x) => x.preset === p.preset);
    const refreshList = () => renderProviderList();

    const isDefault = p.id === config.settings.activeProviderId;
    ed.append(h('div', { class: 'editor-title' },
      h('h2', null, p.name || '(未命名)'),
      isDefault ? h('span', { class: 'badge' }, '全局默认') : h('button', {
        class: 'btn', onclick: () => {
          config.settings.activeProviderId = p.id;
          config.settings.activeModel = '';
          save(true);
          renderProviderList();
          renderProviderEditor();
          renderGeneral();
        }
      }, '设为全局默认')));

    // 基本信息
    const keyInput = textInput(p, 'apiKey', { type: 'password', placeholder: preset?.needKey === false ? '本地服务通常无需填写' : 'sk-...', autocomplete: 'off' });
    const keyToggle = h('button', { class: 'btn', type: 'button', onclick: () => { keyInput.type = keyInput.type === 'password' ? 'text' : 'password'; } }, '显示');
    const urlHints = {
      openai: '填写到 /v1 一级，例如 https://api.openai.com/v1（请求 {baseUrl}/chat/completions）',
      anthropic: '例如 https://api.anthropic.com（请求 {baseUrl}/v1/messages）',
      gemini: '例如 https://generativelanguage.googleapis.com',
      ollama: '例如 http://127.0.0.1:11434（请求 {baseUrl}/api/chat）'
    };
    const urlHint = h('div', { class: 'hint' }, urlHints[p.type]);
    ed.append(
      h('div', { class: 'grid2' },
        field('名称', textInput(p, 'name', {}, { onChange: () => { refreshList(); $('.editor-title h2').textContent = p.name; } })),
        field('接口类型', select(p, 'type', ST.PROVIDER_TYPES.map((t) => [t.id, t.name]), { onChange: () => { urlHint.textContent = urlHints[p.type]; refreshList(); } }))
      ),
      h('div', { class: 'field' }, h('label', null, 'Base URL'), textInput(p, 'baseUrl', { placeholder: preset?.baseUrl }), urlHint),
      field('API Key', h('div', { class: 'inline' }, keyInput, keyToggle), '仅保存在本机浏览器中。'),
      h('div', { class: 'field' }, checkbox(p, 'enabled', '启用（在面板的模型列表中显示）', { onChange: refreshList }))
    );

    // 模型
    const modelsBox = h('div');
    const fetchResult = h('div', { class: 'result' });
    const renderModels = () => {
      modelsBox.innerHTML = '';
      const chips = h('div', { class: 'chips' });
      if (!p.models.length) chips.append(h('span', { class: 'hint' }, '尚未添加模型。可手动输入，或点击「获取模型列表」。'));
      for (const m of p.models) {
        const chip = h('span', { class: 'chip on' + (m === p.defaultModel ? ' default' : ''), title: '点击设为默认模型' },
          (m === p.defaultModel ? '★ ' : '') + m,
          h('span', { class: 'x', title: '移除', onclick: (e) => {
            e.stopPropagation();
            p.models = p.models.filter((x) => x !== m);
            if (p.defaultModel === m) p.defaultModel = p.models[0] || '';
            save(); renderModels(); refreshList();
          } }, '✕'));
        chip.addEventListener('click', () => { p.defaultModel = m; save(); renderModels(); refreshList(); });
        chips.append(chip);
      }
      modelsBox.append(chips);

      const fetched = (fetchedModels[p.id] || []).filter((m) => !p.models.includes(m));
      if (fetched.length) {
        const filter = h('input', { type: 'text', placeholder: `从 ${fetched.length} 个可用模型中筛选…` });
        const box = h('div', { class: 'chips' });
        const draw = () => {
          box.innerHTML = '';
          const q = filter.value.trim().toLowerCase();
          for (const m of fetched.filter((x) => !q || x.toLowerCase().includes(q)).slice(0, 300)) {
            box.append(h('span', { class: 'chip', title: '点击添加', onclick: () => {
              p.models.push(m);
              if (!p.defaultModel) p.defaultModel = m;
              save(); renderModels(); refreshList();
            } }, '＋ ' + m));
          }
        };
        filter.addEventListener('input', draw);
        draw();
        modelsBox.append(h('div', { class: 'field', style: 'margin-top:12px' }, h('div', { class: 'label' }, '可添加的模型'), filter, box));
      }
    };
    const newModel = h('input', { type: 'text', placeholder: '输入模型名称，回车添加' });
    const addModel = () => {
      const v = newModel.value.trim();
      if (!v) return;
      for (const m of v.split(/[,，\s]+/).filter(Boolean)) if (!p.models.includes(m)) p.models.push(m);
      if (!p.defaultModel) p.defaultModel = p.models[0];
      newModel.value = '';
      save(); renderModels(); refreshList();
    };
    newModel.addEventListener('keydown', (e) => { if (e.key === 'Enter') addModel(); });
    const fetchBtn = h('button', { class: 'btn', onclick: async () => {
      fetchBtn.disabled = true;
      setResult(fetchResult, 'info', '正在获取模型列表…');
      const res = await chrome.runtime.sendMessage({ type: 'listModels', provider: p });
      fetchBtn.disabled = false;
      if (res?.ok) {
        fetchedModels[p.id] = res.models;
        setResult(fetchResult, 'ok', `获取到 ${res.models.length} 个模型，点击下方模型即可添加。`);
        if (!p.models.length && res.models.length) {
          // 本地服务首次获取：自动全部添加
          if (p.type === 'ollama' || preset?.needKey === false) {
            p.models = res.models.slice(0, 50);
            p.defaultModel = p.models[0];
            save(); refreshList();
          }
        }
      } else {
        setResult(fetchResult, 'err', '获取失败：' + (res?.error || '未知错误'));
      }
      renderModels();
    } }, '获取模型列表');
    ed.append(
      h('div', { class: 'field' },
        h('div', { class: 'label' }, '模型（★ 为默认模型，点击切换）'),
        modelsBox,
        h('div', { class: 'row' }, newModel, h('button', { class: 'btn', onclick: addModel }, '添加'), fetchBtn),
        fetchResult)
    );
    renderModels();

    // 高级
    const adv = h('details', { class: 'adv' }, h('summary', null, '高级参数'),
      h('div', { class: 'grid2' },
        field('Temperature', numInput(p, 'temperature', { step: '0.1', min: '0', max: '2', placeholder: '留空则不发送（使用模型默认值）' })),
        field('最大输出 Tokens', numInput(p, 'maxTokens', { min: '1', placeholder: '4096' }), '仅 Anthropic 接口必填')
      ),
      field('额外请求头（JSON）', bindInput(h('textarea', { class: 'code', rows: '3', placeholder: '{"X-Custom": "value"}' }, p.extraHeaders || ''), p, 'extraHeaders')),
      field('额外请求体参数（JSON，会合并进请求体）', bindInput(h('textarea', { class: 'code', rows: '3', placeholder: '例如 Ollama 关闭思考：{"think": false}\n或 {"options": {"num_ctx": 8192}}' }, p.extraBody || ''), p, 'extraBody'))
    );
    ed.append(adv);

    // 测试 / 删除
    const testResult = h('div', { class: 'result' });
    const testBtn = h('button', { class: 'btn primary', onclick: async () => {
      if (!p.defaultModel) return setResult(testResult, 'err', '请先添加并选择一个模型');
      testBtn.disabled = true;
      setResult(testResult, 'info', `正在使用 ${p.defaultModel} 测试…`);
      const t0 = performance.now();
      const res = await chrome.runtime.sendMessage({ type: 'testProvider', provider: p, model: p.defaultModel });
      testBtn.disabled = false;
      if (res?.ok) setResult(testResult, 'ok', `✓ 连接成功（${Math.round(performance.now() - t0)} ms）\n模型回复：${res.text}`);
      else setResult(testResult, 'err', '✗ ' + (res?.error || '未知错误'));
    } }, '测试连接');
    const delBtn = h('button', { class: 'btn danger', onclick: () => {
      if (!confirm(`确定删除服务商「${p.name}」？`)) return;
      config.providers = config.providers.filter((x) => x.id !== p.id);
      for (const m of config.modes) if (m.providerId === p.id) { m.providerId = ''; m.model = ''; }
      if (config.settings.activeProviderId === p.id) {
        config.settings.activeProviderId = config.providers[0]?.id || '';
        config.settings.activeModel = '';
      }
      selProviderId = config.providers[0]?.id || null;
      save(true);
      renderProviderList();
      renderProviderEditor();
    } }, '删除');
    ed.append(h('div', { class: 'row' }, testBtn, h('span', { style: 'flex:1' }), delBtn), testResult);
  }

  /* ================= 功能 / Prompt ================= */
  $('#addMode').addEventListener('click', () => {
    const m = {
      id: ST.uid('mode'),
      builtin: false,
      name: '自定义功能',
      icon: '✨',
      enabled: true,
      autoRun: true,
      systemPrompt: 'You are a helpful assistant. Reply in {{targetLang}}.',
      userTemplate: '{{text}}'
    };
    config.modes.push(m);
    selModeId = m.id;
    save(true);
    renderModeList();
    renderModeEditor();
  });

  function renderModeList() {
    const list = $('#modeList');
    list.innerHTML = '';
    config.modes.forEach((m, i) => {
      const move = (d) => (e) => {
        e.stopPropagation();
        const j = i + d;
        if (j < 0 || j >= config.modes.length) return;
        [config.modes[i], config.modes[j]] = [config.modes[j], config.modes[i]];
        save(true);
        renderModeList();
      };
      const item = h('div', { class: 'list-item' + (m.id === selModeId ? ' active' : '') + (m.enabled === false ? ' disabled' : '') },
        h('span', { class: 'emoji' }, m.icon || '✨'),
        h('div', { class: 'grow' },
          h('div', { class: 'name' }, m.name),
          h('div', { class: 'sub' }, (m.builtin ? '内置' : '自定义') + (m.providerId ? ' · 指定模型' : '') + (m.autoRun === false ? ' · 手动' : ''))),
        h('div', { class: 'mini-btns' },
          h('button', { title: '上移', onclick: move(-1) }, '↑'),
          h('button', { title: '下移', onclick: move(1) }, '↓')));
      item.addEventListener('click', () => {
        selModeId = m.id;
        renderModeList();
        renderModeEditor();
      });
      list.append(item);
    });
  }

  function modelOptions(includeFollow) {
    const opts = includeFollow ? [['', '跟随全局默认']] : [];
    for (const p of config.providers) {
      const models = [...new Set([p.defaultModel, ...p.models].filter(Boolean))];
      for (const m of models) opts.push([JSON.stringify({ providerId: p.id, model: m }), `${p.name} / ${m}`]);
    }
    return opts;
  }

  function insertAtCursor(ta, text) {
    const s = ta.selectionStart ?? ta.value.length;
    const e = ta.selectionEnd ?? s;
    ta.setRangeText(text, s, e, 'end');
    ta.focus();
    ta.dispatchEvent(new Event('input'));
  }

  function renderModeEditor() {
    const ed = $('#modeEditor');
    ed.innerHTML = '';
    const m = config.modes.find((x) => x.id === selModeId);
    if (!m) {
      ed.append(h('div', { class: 'empty' }, '从左侧选择一个功能'));
      return;
    }
    const refresh = () => renderModeList();
    ed.append(h('div', { class: 'editor-title' }, h('h2', null, `${m.icon || ''} ${m.name}`)));

    ed.append(
      h('div', { class: 'grid3' },
        field('名称', textInput(m, 'name', {}, { onChange: () => { refresh(); $('.editor-title h2', ed).textContent = `${m.icon || ''} ${m.name}`; } })),
        field('图标（Emoji）', textInput(m, 'icon', { maxlength: '4' }, { onChange: refresh })),
        field('Temperature', numInput(m, 'temperature', { step: '0.1', min: '0', max: '2', placeholder: '跟随服务商' }))
      ),
      h('div', { class: 'row', style: 'margin:0 0 14px' },
        checkbox(m, 'enabled', '启用', { onChange: refresh }),
        checkbox(m, 'autoRun', '划词后自动运行（关闭则等待输入问题，可用 {{input}}）', { onChange: refresh }))
    );

    // 指定模型
    const modelSel = h('select');
    for (const [v, t] of modelOptions(true)) modelSel.append(h('option', { value: v }, t));
    modelSel.value = m.providerId ? JSON.stringify({ providerId: m.providerId, model: m.model || '' }) : '';
    if (modelSel.value === '' && m.providerId) modelSel.value = '';
    modelSel.addEventListener('change', () => {
      if (!modelSel.value) {
        m.providerId = '';
        m.model = '';
      } else {
        const v = JSON.parse(modelSel.value);
        m.providerId = v.providerId;
        m.model = v.model;
      }
      save();
      refresh();
    });
    ed.append(field('使用模型', modelSel, '可为该功能单独指定模型，例如翻译用快速的小模型、语法解析用更强的模型。'));

    const vars = ['text', 'context', 'input', 'targetLang', 'secondLang', 'pageTitle', 'url', 'date'];
    const varBtns = (ta) => h('div', { class: 'var-btns' }, vars.map((v) => h('button', { type: 'button', onclick: () => insertAtCursor(ta, `{{${v}}}`) }, `{{${v}}}`)));
    const sysTa = bindInput(h('textarea', { class: 'code tall', spellcheck: 'false' }), m, 'systemPrompt');
    sysTa.value = m.systemPrompt || '';
    const userTa = bindInput(h('textarea', { class: 'code', rows: '6', spellcheck: 'false' }), m, 'userTemplate');
    userTa.value = m.userTemplate || '';
    ed.append(
      h('div', { class: 'field' }, h('label', null, 'System Prompt'), sysTa, varBtns(sysTa)),
      h('div', { class: 'field' }, h('label', null, '用户消息模板'), userTa, varBtns(userTa),
        h('div', { class: 'hint' }, '支持 {{#context}}…{{/context}}（有值时输出）与 {{^input}}…{{/input}}（为空时输出）。'))
    );

    // 预览
    const preview = h('pre', { class: 'result', style: 'white-space:pre-wrap;font-size:12px' });
    const previewBtn = h('button', { class: 'btn', onclick: () => {
      const msgs = ST.buildMessages(config, m, {
        text: 'The quick brown fox jumps over the lazy dog.',
        context: 'Typing practice: The quick brown fox jumps over the lazy dog. It contains every letter of the alphabet.',
        pageTitle: '示例页面',
        url: 'https://example.com'
      }, []);
      setResult(preview, 'info', msgs.map((x) => `【${x.role}】\n${x.content}`).join('\n\n'));
    } }, '预览渲染后的 Prompt');

    const btns = [previewBtn, h('span', { style: 'flex:1' })];
    btns.push(h('button', { class: 'btn', onclick: () => {
      const copy = Object.assign(ST.clone(m), { id: ST.uid('mode'), builtin: false, name: m.name + ' 副本' });
      config.modes.splice(config.modes.indexOf(m) + 1, 0, copy);
      selModeId = copy.id;
      save(true);
      renderModeList();
      renderModeEditor();
    } }, '复制'));
    if (m.builtin) {
      btns.push(h('button', { class: 'btn', onclick: () => {
        const def = ST.BUILTIN_MODES.find((x) => x.id === m.id);
        if (!def || !confirm('将该功能的名称与 Prompt 恢复为默认值？')) return;
        Object.assign(m, ST.clone(def), { providerId: m.providerId, model: m.model });
        save(true);
        renderModeList();
        renderModeEditor();
      } }, '恢复默认 Prompt'));
    }
    btns.push(h('button', { class: 'btn danger', onclick: () => {
      if (!confirm(`确定删除功能「${m.name}」？`)) return;
      config.modes = config.modes.filter((x) => x.id !== m.id);
      if (config.settings.defaultMode === m.id) config.settings.defaultMode = config.modes[0]?.id || '';
      selModeId = config.modes[0]?.id || null;
      save(true);
      renderModeList();
      renderModeEditor();
    } }, '删除'));
    ed.append(h('div', { class: 'row' }, btns), preview);

    const missing = ST.BUILTIN_MODES.filter((b) => !config.modes.some((x) => x.id === b.id));
    if (missing.length) {
      ed.append(h('div', { class: 'row' }, h('span', { class: 'muted', style: 'margin:0' }, '已删除的内置功能：'),
        missing.map((b) => h('button', { class: 'btn', onclick: () => {
          config.modes.push(ST.clone(b));
          save(true);
          renderModeList();
          renderModeEditor();
        } }, `恢复「${b.icon} ${b.name}」`))));
    }
  }

  /* ================= 通用设置 ================= */
  function renderGeneral() {
    const form = $('#generalForm');
    form.innerHTML = '';
    const s = config.settings;
    const langList = h('datalist', { id: 'langs' }, ST.LANGUAGES.map((l) => h('option', { value: l })));

    const globalSel = h('select');
    for (const [v, t] of modelOptions(false)) globalSel.append(h('option', { value: v }, t));
    const prov = config.providers.find((p) => p.id === s.activeProviderId);
    const curModel = s.activeModel || prov?.defaultModel || '';
    globalSel.value = prov ? JSON.stringify({ providerId: prov.id, model: curModel }) : '';
    globalSel.addEventListener('change', () => {
      const v = JSON.parse(globalSel.value);
      s.activeProviderId = v.providerId;
      s.activeModel = v.model;
      save();
      renderProviderList();
    });

    const modifierField = field('修饰键', select(s, 'modifierKey', [['alt', 'Alt / Option'], ['ctrl', 'Ctrl'], ['shift', 'Shift'], ['meta', 'Cmd / Win']]));
    const toggleModifier = () => (modifierField.style.display = s.triggerMode === 'modifier' ? '' : 'none');

    form.append(
      langList,
      h('div', { class: 'grid2' },
        field('目标语言', textInput(s, 'targetLang', { list: 'langs' }), '翻译、解释的输出语言，可自由输入。'),
        field('第二语言', textInput(s, 'secondLang', { list: 'langs' }), '当原文已是目标语言时，翻译成该语言。')
      ),
      field('全局默认模型', globalSel, '未单独指定模型的功能都使用它；也可在面板顶部随时切换。'),
      h('div', { class: 'grid2' },
        field('划词触发方式', select(s, 'triggerMode', [['icon', '显示悬浮图标，点击后打开'], ['auto', '选中后直接打开面板'], ['modifier', '按住修饰键选中时打开'], ['off', '关闭划词（仅快捷键 / 右键菜单）']], { onChange: toggleModifier })),
        modifierField
      ),
      h('div', { class: 'grid2' },
        field('默认功能', select(s, 'defaultMode', config.modes.map((m) => [m.id, `${m.icon} ${m.name}`]))),
        field('主题', select(s, 'theme', [['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色']]))
      ),
      h('div', { class: 'field' },
        checkbox(s, 'autoWordMode', '选中单个单词 / 短词组时自动使用「单词」功能'), h('br'),
        checkbox(s, 'showReasoning', '显示推理模型的思考过程'), h('br'),
        checkbox(s, 'showSource', '在面板中显示原文')),
      h('div', { class: 'grid2' },
        field('字体大小（px）', numInput(s, 'fontSize', { min: '11', max: '22' })),
        field('面板宽度（px）', numInput(s, 'panelWidth', { min: '300', max: '900' }))
      ),
      h('div', { class: 'grid2' },
        field('上下文最大字数', numInput(s, 'maxContextChars', { min: '0', max: '5000' }), '提取选中文本所在段落作为 {{context}}，设为 0 关闭。'),
        field('选中文本最大字数', numInput(s, 'maxSelectionChars', { min: '100', max: '50000' }), '超出部分会被截断。')
      ),
      field('禁用网站（每行一个）', bindInput(h('textarea', { rows: '4', placeholder: 'example.com\n*.google.com\nhttps://docs.example.com/' }, s.blacklist || ''), s, 'blacklist'),
        '在这些网站上不显示划词图标（快捷键与右键菜单仍可用）。支持 * 通配符。'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }) }, '修改快捷键'))
    );
    toggleModifier();
  }

  /* ================= 导入导出 ================= */
  $('#exportBtn').addEventListener('click', () => {
    const data = ST.clone(config);
    if (!$('#exportKeys').checked) for (const p of data.providers) p.apiKey = '';
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `ai-selection-config-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  $('#importFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || !Array.isArray(data.providers) || !Array.isArray(data.modes)) throw new Error('文件格式不正确');
      for (const p of data.providers) {
        if (!p.apiKey) {
          const old = config.providers.find((x) => x.id === p.id);
          if (old) p.apiKey = old.apiKey;
        }
      }
      config = ST.normalizeConfig(data);
      selProviderId = config.providers[0]?.id || null;
      selModeId = config.modes[0]?.id || null;
      save(true);
      renderAll();
      alert('导入成功');
    } catch (err) {
      alert('导入失败：' + err.message);
    }
    e.target.value = '';
  });

  $('#resetAll').addEventListener('click', () => {
    if (!confirm('确定清空所有配置（包括 API Key）并恢复默认？')) return;
    config = ST.defaultConfig();
    selProviderId = config.providers[0]?.id || null;
    selModeId = config.modes[0]?.id || null;
    save(true);
    renderAll();
  });

  function renderAll() {
    renderProviderList();
    renderProviderEditor();
    renderModeList();
    renderModeEditor();
    renderGeneral();
  }
  renderAll();
})();
