(function () {
  'use strict';
  const api = globalThis.browser || globalThis.chrome;
  let host, popup, bubble, enabled = true, token = 0;

  api.storage.local.get('enabled').then((r) => { enabled = r.enabled !== false; });
  api.storage.onChanged.addListener((changes) => {
    if (changes.enabled) enabled = changes.enabled.newValue !== false;
  });

  function sensitive(sel) {
    const nodes = [document.activeElement, sel.anchorNode, sel.focusNode];
    return nodes.some((n) => {
      const e = n && n.nodeType === 3 ? n.parentElement : n;
      return e && e.closest && (e.isContentEditable || e.closest('input, textarea, select, [contenteditable], [role="textbox"]'));
    });
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function init() {
    if (host) return;
    host = document.createElement('div');
    host.id = 'wp-host';
    document.documentElement.appendChild(host);
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; }
      #wp-box, #wp-bub { position: absolute; z-index: 2147483647; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; }
      #wp-bub { width: 28px; height: 28px; padding: 0; border: 0; background: #4f46e5; border-radius: 50%; color: #fff;
        display: none; align-items: center; justify-content: center; cursor: pointer; font-weight: 700; font-size: 14px;
        box-shadow: 0 2px 8px rgba(0,0,0,.25); }
      #wp-box { overflow-wrap: anywhere; width: 300px; max-width: calc(100vw - 16px); max-height: 60vh; overflow: auto; box-sizing: border-box;
        background: #fff; border: 1px solid #e0e0e0; border-radius: 12px; padding: 14px; display: none;
        box-shadow: 0 10px 25px rgba(0,0,0,.2); color: #1a1a1a; font-size: 13px; line-height: 1.5; }
      #wp-box:focus { outline: 2px solid #818cf8; }
      button:focus-visible { outline: 2px solid #818cf8; outline-offset: 2px; }
      .head { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
      .title { font-weight: 700; font-size: 17px; color: #4f46e5; }
      .phon { color: #6b7280; font-size: 12px; }
      .audio { margin-left: auto; background: #f3f4f6; border: 0; border-radius: 50%; width: 26px; height: 26px; cursor: pointer; color: inherit; }
      .audio:disabled { opacity: .45; cursor: default; }
      .meaning { margin-top: 8px; border-top: 1px solid #f0f0f0; padding-top: 8px; }
      .pos { font-style: italic; color: #6b7280; font-size: 12px; }
      .ex { color: #6b7280; font-style: italic; margin-top: 2px; }
      .src { margin-top: 8px; font-size: 11px; color: #6b7280; }
      .src a { color: #4f46e5; }
      @media (prefers-color-scheme: dark) {
        #wp-box { background: #1f2937; color: #f9fafb; border-color: #374151; }
        .title, .src a { color: #818cf8; }
        .audio { background: #374151; }
        .meaning { border-color: #374151; }
        .phon, .pos, .ex, .src { color: #9ca3af; }
      }`;
    popup = el('div'); popup.id = 'wp-box';
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-label', 'WordPop definition');
    popup.tabIndex = -1;
    bubble = el('button', '', 'W'); bubble.id = 'wp-bub';
    bubble.type = 'button';
    bubble.setAttribute('aria-label', 'Look up selection');
    bubble.addEventListener('click', () => render(bubble.dataset.word, JSON.parse(bubble.dataset.rect)));
    shadow.append(style, popup, bubble);
  }

  function position(node, rect) {
    const w = node === popup ? Math.min(300, window.innerWidth - 16) : 28;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - w - 16)) + window.scrollX;
    node.style.top = (rect.bottom + window.scrollY + 6) + 'px';
    node.style.left = left + 'px';
  }

  function build(res) {
    const frag = document.createDocumentFragment();
    if (res.type === 'dict') {
      const e = res.entry;
      const head = el('div', 'head');
      head.append(el('span', 'title', e.word));
      if (e.phonetic) head.append(el('span', 'phon', e.phonetic));
      if (e.audio) {
        const btn = el('button', 'audio', '\u25B6');
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Play pronunciation');
        const unavailable = () => {
          btn.disabled = true;
          btn.setAttribute('aria-label', 'Pronunciation unavailable');
          btn.title = 'Pronunciation unavailable';
        };
        btn.addEventListener('click', () => {
          const a = new Audio(e.audio);
          a.addEventListener('error', unavailable);
          a.play().catch(unavailable);
        });
        head.append(btn);
      }
      frag.append(head);
      e.meanings.forEach((m) => {
        const box = el('div', 'meaning');
        box.append(el('div', 'pos', m.pos), el('div', '', m.definition));
        if (m.example) box.append(el('div', 'ex', '\u201C' + m.example + '\u201D'));
        frag.append(box);
      });
    } else if (res.type === 'wiki') {
      frag.append(el('div', 'title', res.entry.title), el('div', '', res.entry.extract));
      const src = el('div', 'src', 'Wikipedia');
      frag.append(src);
    }
    return frag;
  }

  async function render(word, rect) {
    const mine = ++token;
    popup.style.display = 'block';
    popup.replaceChildren(el('div', '', 'Looking up\u2026'));
    position(popup, rect);
    bubble.style.display = 'none';
    let res;
    try { res = await api.runtime.sendMessage({ type: 'lookup', word }); } catch (e) { res = null; }
    if (mine !== token) return;
    if (!res || !res.ok) {
      let msg = res && res.error === 'network' ? 'Could not reach the dictionary. Check your connection.' : 'No results.';
      popup.replaceChildren(el('div', '', msg));
      fit(rect);
      return;
    }
    popup.replaceChildren(build(res));
    fit(rect);
  }

  function fit(rect) {
    const h = popup.offsetHeight;
    if (rect.bottom + h + 12 > window.innerHeight && rect.top - h - 12 > 0) {
      popup.style.top = (rect.top + window.scrollY - h - 6) + 'px';
    }
  }

  function hide() {
    if (!host) return;
    token++;
    popup.style.display = 'none';
    bubble.style.display = 'none';
  }

  function fromSelection(auto) {
    if (!enabled) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    if (sensitive(sel)) return;
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    if (!text || text.length > 300) return;
    init();
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (text.includes(' ') && auto) {
      bubble.dataset.word = text;
      bubble.dataset.rect = JSON.stringify({ left: rect.left, top: rect.top, bottom: rect.bottom });
      token++;
      popup.style.display = 'none';
      bubble.style.display = 'flex';
      position(bubble, rect);
    } else {
      render(text, rect);
      if (!auto) popup.focus({ preventScroll: true });
    }
  }

  document.addEventListener('mouseup', (e) => {
    if (!e.isTrusted || (host && e.composedPath().includes(host))) return;
    fromSelection(true);
  });

  document.addEventListener('mousedown', (e) => {
    if (e.isTrusted && host && !e.composedPath().includes(host)) hide();
  });
  document.addEventListener('keydown', (e) => {
    if (!e.isTrusted) return;
    if (e.key === 'Escape') hide();
    else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyW') {
      e.preventDefault();
      fromSelection(false);
    }
  });
})();
