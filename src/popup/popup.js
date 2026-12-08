/* 工具栏弹窗：手动输入文本处理 */
(async () => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  let config = await ST.loadConfig();
  const modes = config.modes.filter((m) => m.enabled !== false);
  let modeId = modes.some((m) => m.id === config.settings.defaultMode) ? config.settings.defaultMode : modes[0]?.id;
  let override = null;
  let port = null;
  let answer = '';

  const input = $('#input');
  const output = $('#output');
  const runBtn = $('#run');

  // 恢复上次输入
  const { popupDraft } = await chrome.storage.session.get('popupDraft').catch(() => ({}));
  if (popupDraft) input.value = popupDraft;
  input.addEventListener('input', () => chrome.storage.session.set({ popupDraft: input.value }).catch(() => {}));
  input.focus();

  function renderTabs() {
    const tabs = $('#tabs');
    tabs.innerHTML = '';
    for (const m of modes) {
      const b = document.createElement('button');
      b.className = 'tab' + (m.id === modeId ? ' active' : '');
      b.textContent = `${m.icon || ''} ${m.name}`;
      b.onclick = () => {
        modeId = m.id;
        renderTabs();
        renderModels();
        if (input.value.trim()) run();
      };
      tabs.append(b);
    }
  }

  function renderModels() {
    const sel = $('#model');
    sel.innerHTML = '';
    const { provider, model } = ST.resolveModel(config, ST.getMode(config, modeId), override);
    for (const p of config.providers.filter((x) => x.enabled !== false)) {
      const g = document.createElement('optgroup');
      g.label = p.name;
      for (const m of [...new Set([p.defaultModel, ...p.models].filter(Boolean))]) {
        const o = document.createElement('option');
        o.value = JSON.stringify({ providerId: p.id, model: m });
        o.textContent = m;
        o.selected = p.id === provider?.id && m === model;
        g.append(o);
      }
      sel.append(g);
    }
  }
  $('#model').onchange = (e) => {
    override = JSON.parse(e.target.value);
  };

  function stop() {
    if (port) {
      try { port.disconnect(); } catch (_) { /* ignore */ }
      port = null;
    }
    runBtn.textContent = '运行';
    runBtn.classList.remove('stop');
  }

  function run() {
    const text = input.value.trim();
    if (!text) return;
    stop();
    answer = '';
    let reasoning = '';
    output.innerHTML = '<div class="meta">生成中…</div>';
    $('#copy').hidden = true;
    $('#meta').textContent = '';
    runBtn.textContent = '停止';
    runBtn.classList.add('stop');
    const p = (port = chrome.runtime.connect({ name: 'st-llm' }));
    let queued = false;
    const draw = () => {
      queued = false;
      output.innerHTML = '';
      if (reasoning && config.settings.showReasoning) {
        const d = document.createElement('details');
        d.open = !answer;
        d.innerHTML = '<summary>思考过程</summary>';
        const div = document.createElement('div');
        div.textContent = reasoning;
        d.append(div);
        output.append(d);
      }
      const md = document.createElement('div');
      md.innerHTML = STMarkdown.render(answer);
      output.append(md);
    };
    p.onMessage.addListener((ev) => {
      if (p !== port) return;
      if (ev.type === 'meta') $('#meta').textContent = `${ev.providerName} · ${ev.model}`;
      else if (ev.type === 'text') answer += ev.text;
      else if (ev.type === 'reasoning') reasoning += ev.text;
      else if (ev.type === 'error') {
        stop();
        const e = document.createElement('div');
        e.className = 'err';
        e.textContent = ev.error;
        output.innerHTML = '';
        output.append(e);
        return;
      } else if (ev.type === 'done' || ev.type === 'aborted') {
        stop();
        draw();
        $('#copy').hidden = !answer;
        return;
      }
      if (!queued) {
        queued = true;
        requestAnimationFrame(draw);
      }
    });
    p.postMessage({ type: 'run', modeId, vars: { text, input: '' }, turns: [], override });
  }

  runBtn.onclick = () => (port ? stop() : run());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      run();
    }
  });
  $('#copy').onclick = async () => {
    await navigator.clipboard.writeText(answer.trim());
    $('#copy').textContent = '已复制';
    setTimeout(() => ($('#copy').textContent = '复制'), 1200);
  };
  $('#openOptions').onclick = () => chrome.runtime.openOptionsPage();

  renderTabs();
  renderModels();
})();
