/*
 * 轻量、安全的 Markdown 渲染器（先转义 HTML，再解析常用语法）。
 * 支持：标题、段落、粗体/斜体/删除线、行内代码、代码块、引用、有序/无序列表（含嵌套）、表格、分隔线、链接。
 */
(function (g) {
  'use strict';
  if (g.STMarkdown) return;

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function inline(text) {
    const codes = [];
    let s = esc(text).replace(/`([^`\n]+)`/g, (_, c) => {
      codes.push(c);
      return '\u0000' + (codes.length - 1) + '\u0000';
    });
    s = s
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
      .replace(/__(?=\S)([\s\S]*?\S)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?!\*)/g, '$1<em>$2</em>')
      .replace(/(^|[^_\w])_(?=\S)([^_\n]*?\S)_(?![_\w])/g, '$1<em>$2</em>')
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => '<code>' + codes[+i] + '</code>');
  }

  const reList = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const reTableSep = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

  function splitRow(line) {
    let l = line.trim();
    if (l.startsWith('|')) l = l.slice(1);
    if (l.endsWith('|')) l = l.slice(0, -1);
    return l.split('|').map((c) => c.trim());
  }

  function renderList(lines, start) {
    // 返回 [html, nextIndex]
    const base = lines[start].match(reList)[1].replace(/\t/g, '    ').length;
    const ordered = /\d/.test(lines[start].match(reList)[2]);
    let html = ordered ? '<ol>' : '<ul>';
    let i = start;
    while (i < lines.length) {
      const m = lines[i].match(reList);
      if (!m) {
        // 列表项的续行
        if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && html.endsWith('</li>')) {
          html = html.slice(0, -5) + '<br>' + inline(lines[i].trim()) + '</li>';
          i++;
          continue;
        }
        break;
      }
      const indent = m[1].replace(/\t/g, '    ').length;
      if (indent < base) break;
      if (indent > base) {
        const [sub, next] = renderList(lines, i);
        html = html.endsWith('</li>') ? html.slice(0, -5) + sub + '</li>' : html + sub;
        i = next;
        continue;
      }
      if (/\d/.test(m[2]) !== ordered) break;
      html += '<li>' + inline(m[3]) + '</li>';
      i++;
    }
    html += ordered ? '</ol>' : '</ul>';
    return [html, i];
  }

  function render(src) {
    const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let para = [];
    const flush = () => {
      if (para.length) {
        out.push('<p>' + para.map(inline).join('<br>') + '</p>');
        para = [];
      }
    };
    for (let i = 0; i < lines.length; ) {
      const line = lines[i];

      // 代码块
      const fence = line.match(/^\s*(```|~~~)\s*([\w+-]*)/);
      if (fence) {
        flush();
        const buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(fence[1])) buf.push(lines[i++]);
        i++;
        out.push('<pre><code' + (fence[2] ? ' data-lang="' + esc(fence[2]) + '"' : '') + '>' + esc(buf.join('\n')) + '</code></pre>');
        continue;
      }
      if (!line.trim()) {
        flush();
        i++;
        continue;
      }
      const h = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (h) {
        flush();
        out.push('<h' + h[1].length + '>' + inline(h[2]) + '</h' + h[1].length + '>');
        i++;
        continue;
      }
      if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
        flush();
        out.push('<hr>');
        i++;
        continue;
      }
      if (/^\s*>/.test(line)) {
        flush();
        const buf = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
        out.push('<blockquote>' + render(buf.join('\n')) + '</blockquote>');
        continue;
      }
      if (line.includes('|') && i + 1 < lines.length && reTableSep.test(lines[i + 1])) {
        flush();
        const head = splitRow(line);
        i += 2;
        let t = '<div class="md-table"><table><thead><tr>' + head.map((c) => '<th>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>';
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          t += '<tr>' + splitRow(lines[i]).map((c) => '<td>' + inline(c) + '</td>').join('') + '</tr>';
          i++;
        }
        out.push(t + '</tbody></table></div>');
        continue;
      }
      if (reList.test(line)) {
        flush();
        const [html, next] = renderList(lines, i);
        out.push(html);
        i = next;
        continue;
      }
      para.push(line.trim());
      i++;
    }
    flush();
    return out.join('\n');
  }

  g.STMarkdown = { render, escape: esc };
})(globalThis);
