# AI 划词助手（Chrome 扩展）

选中网页文本，一键调用大模型完成：**翻译 · 语法语义解析 · 单词释义 · 改写润色 · 追问对话**。
支持主流云端服务商与本地模型，所有 Prompt 均可自定义。

## 功能

- **划词触发**：悬浮图标 / 选中即弹出 / 按住修饰键 / 仅快捷键，四种方式可选；`Alt+Q` 快捷键；右键菜单直达任一功能；工具栏弹窗可手动输入。
- **内置 5 个功能**（Prompt 均可修改、可恢复默认）
  - 🌐 翻译：自动识别，若原文已是目标语言则译为第二语言，结合段落上下文消歧。
  - 🧩 语法语义：句子结构拆解、语法点、关键词在语境中的含义、语气与言外之意。
  - 📖 单词：音标、词性释义、**当前语境中的含义**、例句、搭配、近反义词、词源。选中单个单词时自动切换。
  - ✍️ 改写：纠错（列出修改原因）+ 润色 / 正式 / 口语 / 精简多个版本；在输入框中选中时可一键「替换原文」。
  - 💬 对话：围绕选中内容提问，支持多轮追问。
- **自定义功能**：新建任意数量的功能（名称、图标、System Prompt、用户模板、单独指定模型与 temperature），自动出现在面板标签和右键菜单。
- **所有功能都支持继续追问**，流式输出，可停止 / 重新生成 / 复制，Markdown 渲染（表格、列表、代码块）。
- **推理模型**：DeepSeek-R1、QwQ、Qwen3、Claude thinking、Gemini thinking 的思考过程单独折叠显示（含 `<think>` 标签解析）。
- 面板可拖动、可调整大小、可固定；浅色 / 深色主题；原文朗读（TTS）；网站黑名单。

## 支持的服务商

| 接口类型 | 预设 |
|---|---|
| OpenAI 兼容 `/chat/completions` | OpenAI、DeepSeek、OpenRouter、Groq、Mistral、xAI、硅基流动、阿里云百炼/通义、Moonshot/Kimi、智谱 GLM、**llama.cpp server**、**LM Studio**、**vLLM / SGLang**、任意自定义 |
| Anthropic 原生 `/v1/messages` | Claude |
| Gemini 原生 `streamGenerateContent` | Google Gemini |
| Ollama 原生 `/api/chat` | **Ollama** |

每个服务商都可以「获取模型列表」「测试连接」，并支持额外请求头 / 额外请求体（JSON）等高级参数。

## 安装

1. 下载或克隆本仓库（或解压 `ai-selection-assistant.zip`）。
2. 打开 `chrome://extensions`，开启右上角「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择本目录（包含 `manifest.json` 的文件夹）。
4. 首次安装会自动打开设置页：添加服务商、填写 API Key、选择模型，点击「测试连接」。

## 本地模型说明

- **Ollama**：默认地址 `http://127.0.0.1:11434`，点「获取模型列表」即可自动添加已下载模型。
  Ollama 默认拒绝来自浏览器扩展的跨域请求，本扩展通过 `declarativeNetRequest` 只对**自己发出**的请求移除 `Origin` 头来解决（网页发出的请求不受影响）。若仍报 403，请设置环境变量后重启 Ollama：
  ```bash
  OLLAMA_ORIGINS="chrome-extension://*" ollama serve
  ```
  关闭 Qwen3 等模型的思考：在服务商「高级参数 → 额外请求体」填 `{"think": false}`。
- **llama.cpp**：`llama-server -m model.gguf --port 8080`，使用「llama.cpp server」预设（模型名可任意）。
- **LM Studio**：开发者页面启动本地服务器（默认 `1234` 端口）。
- **vLLM / SGLang**：OpenAI 兼容接口，默认 `http://127.0.0.1:8000/v1`。

## Prompt 变量

| 变量 | 含义 |
|---|---|
| `{{text}}` | 选中的文本 |
| `{{context}}` | 选中文本所在段落（与选中文本基本相同则为空） |
| `{{input}}` | 关闭「自动运行」时，用户在面板输入的第一个问题 |
| `{{targetLang}}` / `{{secondLang}}` | 目标语言 / 第二语言 |
| `{{pageTitle}}` / `{{url}}` / `{{date}}` | 页面标题 / 地址 / 日期 |
| `{{#var}}…{{/var}}` | var 非空时输出 |
| `{{^var}}…{{/var}}` | var 为空时输出 |

## 项目结构

```
manifest.json
src/background.js          # Service Worker：模型调用（流式端口）、右键菜单、快捷键、Ollama Origin 规则
src/shared/defaults.js     # 默认设置、内置 Prompt、服务商预设、模板渲染、消息构建
src/shared/providers.js    # OpenAI 兼容 / Anthropic / Gemini / Ollama 流式适配器 + <think> 解析
src/shared/markdown.js     # 轻量安全的 Markdown 渲染
src/content/content.js     # 划词监听、悬浮按钮、结果面板（Shadow DOM）
src/content/panel.css
src/options/               # 设置页
src/popup/                 # 工具栏弹窗
```

无需构建，纯原生 JavaScript（Manifest V3）。

## 隐私

配置与 API Key 仅保存在本机 `chrome.storage.local`；选中的文本只发送到你配置的服务商。

## 已知限制

- Chrome 内置 PDF 阅读器、`chrome://` 页面和 Chrome 网上应用店页面中无法注入脚本，划词不可用（可使用工具栏弹窗）。
- 安装前已打开的页面会自动注入脚本；若划词无反应，刷新页面即可。

## 发布新版本

仓库配置了 GitHub Actions 自动发布（`.github/workflows/release.yml`）：

1. 修改 `manifest.json` 中的 `version`（如 `1.0.1`）并提交推送。
2. 打同名标签并推送：
   ```bash
   git tag v1.0.1 && git push origin v1.0.1
   ```
3. 工作流会校验标签与 `manifest.json` 版本一致、检查语法、打包 zip，并创建 GitHub Release（附带自动生成的更新日志）。
