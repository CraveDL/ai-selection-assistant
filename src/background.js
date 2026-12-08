/* Service worker：负责调用模型（绕过页面 CORS）、右键菜单、快捷键 */
importScripts('shared/defaults.js', 'shared/providers.js');

const CONTENT_FILES = ['src/shared/defaults.js', 'src/shared/markdown.js', 'src/content/content.js'];

/* ---------------- 安装 / 启动 ---------------- */
chrome.runtime.onInstalled.addListener(async (details) => {
  const { config } = await chrome.storage.local.get('config');
  if (!config) await ST.saveConfig(ST.defaultConfig());
  await setupOriginRule();
  await rebuildMenus();
  if (details.reason === 'install') {
    chrome.runtime.openOptionsPage();
    injectIntoOpenTabs();
  }
});

chrome.runtime.onStartup.addListener(() => {
  setupOriginRule();
  rebuildMenus();
});

/*
 * Ollama 默认会拒绝 Origin 为 chrome-extension:// 的请求（403）。
 * 这里仅对「本扩展自己发出的请求」移除 Origin 头，网页发出的请求不受影响。
 */
async function setupOriginRule() {
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [1],
      addRules: [
        {
          id: 1,
          priority: 1,
          action: { type: 'modifyHeaders', requestHeaders: [{ header: 'origin', operation: 'remove' }] },
          condition: { initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest', 'other'] }
        }
      ]
    });
  } catch (e) {
    console.warn('[AI 划词] 设置 Origin 规则失败', e);
  }
}

async function injectIntoOpenTabs() {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  for (const tab of tabs) {
    chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: CONTENT_FILES }).catch(() => {});
  }
}

/* ---------------- 模型调用：通过长连接端口流式返回 ---------------- */
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'st-llm') return;
  let controller = null;
  let alive = true;
  const send = (msg) => {
    if (!alive) return;
    try {
      port.postMessage(msg);
    } catch (_) {
      alive = false;
    }
  };
  port.onDisconnect.addListener(() => {
    alive = false;
    controller?.abort();
  });
  port.onMessage.addListener(async (msg) => {
    if (msg.type === 'abort') {
      controller?.abort();
      return;
    }
    if (msg.type !== 'run') return;
    controller?.abort();
    const ac = (controller = new AbortController());
    try {
      const config = await ST.loadConfig();
      const mode = msg.mode || ST.getMode(config, msg.modeId);
      if (!mode) throw new Error('找不到该功能，可能已被删除');
      const { provider, model } = ST.resolveModel(config, mode, msg.override);
      if (!provider) throw new Error('还没有配置任何服务商，请先在设置页添加。');
      if (!model) throw new Error(`服务商「${provider.name}」未设置模型，请在设置页填写或点击「获取模型列表」。`);
      const messages = ST.buildMessages(config, mode, msg.vars, msg.turns);
      send({ type: 'meta', providerName: provider.name, model });
      const temperature = mode.temperature != null && mode.temperature !== '' ? Number(mode.temperature)
        : provider.temperature != null && provider.temperature !== '' ? Number(provider.temperature) : null;
      for await (const ev of STProviders.streamChat(provider, model, messages, { temperature }, ac.signal)) {
        if (ac.signal.aborted) break;
        send(ev);
      }
      send({ type: ac.signal.aborted ? 'aborted' : 'done' });
    } catch (e) {
      if (ac.signal.aborted || e.name === 'AbortError') send({ type: 'aborted' });
      else send({ type: 'error', error: friendlyError(e) });
    }
  });
});

function friendlyError(e) {
  const m = String(e && e.message ? e.message : e);
  if (/Failed to fetch|NetworkError|ERR_CONNECTION/i.test(m)) {
    return '网络请求失败：无法连接到服务地址。请检查 Base URL、网络/代理，若是本地模型请确认服务已启动。\n(' + m + ')';
  }
  return m;
}

/* ---------------- 设置页调用的工具消息 ---------------- */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case 'listModels':
        return { ok: true, models: await STProviders.listModels(msg.provider) };
      case 'testProvider': {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 60000);
        let text = '';
        let reasoning = '';
        try {
          const messages = [{ role: 'user', content: 'Reply with exactly: OK' }];
          for await (const ev of STProviders.streamChat(msg.provider, msg.model, messages, {}, ac.signal)) {
            if (ev.type === 'text') text += ev.text;
            else reasoning += ev.text;
            if (text.length > 200) break;
          }
        } finally {
          clearTimeout(timer);
        }
        return { ok: true, text: text.trim() || (reasoning ? '(仅返回了思考内容) ' + reasoning.slice(0, 100) : '(空响应)') };
      }
      case 'openOptions':
        chrome.runtime.openOptionsPage();
        return { ok: true };
      default:
        return { ok: false, error: 'unknown message' };
    }
  })()
    .then(sendResponse)
    .catch((e) => sendResponse({ ok: false, error: friendlyError(e) }));
  return true;
});

/* ---------------- 右键菜单 ---------------- */
let menuTimer = null;
async function rebuildMenus() {
  const config = await ST.loadConfig();
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: 'st-root', title: 'AI 划词：%s', contexts: ['selection'] });
  for (const m of config.modes.filter((x) => x.enabled !== false)) {
    chrome.contextMenus.create({ id: 'st-mode:' + m.id, parentId: 'st-root', title: `${m.icon || ''} ${m.name}`.trim(), contexts: ['selection'] });
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.config) return;
  const a = JSON.stringify((changes.config.oldValue?.modes || []).map((m) => [m.id, m.name, m.icon, m.enabled]));
  const b = JSON.stringify((changes.config.newValue?.modes || []).map((m) => [m.id, m.name, m.icon, m.enabled]));
  if (a !== b) {
    clearTimeout(menuTimer);
    menuTimer = setTimeout(rebuildMenus, 300);
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || !String(info.menuItemId).startsWith('st-mode:')) return;
  const modeId = String(info.menuItemId).slice('st-mode:'.length);
  sendToTab(tab.id, { type: 'open-panel', modeId, text: info.selectionText }, info.frameId);
});

/* ---------------- 快捷键 ---------------- */
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'open-panel') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) sendToTab(tab.id, { type: 'open-panel', fromShortcut: true });
});

async function sendToTab(tabId, msg, frameId) {
  const opts = frameId != null ? { frameId } : undefined;
  try {
    await chrome.tabs.sendMessage(tabId, msg, opts);
  } catch (_) {
    // 内容脚本尚未注入（例如扩展安装前已打开的页面），注入后重试
    try {
      await chrome.scripting.executeScript({
        target: frameId != null ? { tabId, frameIds: [frameId] } : { tabId, allFrames: true },
        files: CONTENT_FILES
      });
      await chrome.tabs.sendMessage(tabId, msg, opts);
    } catch (e) {
      console.warn('[AI 划词] 无法在此页面运行：', e.message);
    }
  }
}
