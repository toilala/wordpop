import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '../..');
const PORT = 8787;
for (const target of ['chrome', 'firefox']) {
  const from = path.join(root, 'dist', target);
  const to = path.join(root, 'dist-test', target);
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
  let bg = fs.readFileSync(path.join(to, 'background.js'), 'utf8');
  bg = bg.replace('https://api.dictionaryapi.dev/api/v2/entries/en/', `http://127.0.0.1:${PORT}/dict/`)
    .replace('https://en.wikipedia.org/api/rest_v1/page/summary/', `http://127.0.0.1:${PORT}/wiki/`);
  fs.writeFileSync(path.join(to, 'background.js'), bg);
  const hook = `
    shadow.append(style, popup, bubble);
    document.addEventListener('wp-test-bubble', () => bubble.click());
    document.addEventListener('wp-test-audio', () => { const a = popup.querySelector('.audio'); if (a) a.click(); });
    setInterval(() => {
      const r = popup.getBoundingClientRect();
      host.dataset.s = JSON.stringify({
        pd: popup.style.display, bd: bubble.style.display, text: popup.innerText,
        rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: innerWidth, h: innerHeight },
        audio: !!popup.querySelector('.audio'), ad: !!(popup.querySelector('.audio') || {}).disabled, al: (popup.querySelector('.audio') || { getAttribute: () => '' }).getAttribute('aria-label'), sw: popup.scrollWidth, cw: popup.clientWidth, bad: popup.querySelectorAll('img,script,b').length,
        pf: shadow.activeElement === popup, bf: shadow.activeElement === bubble,
        br: (() => { const q = bubble.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; })()
      });
    }, 50);`;
  const cs = fs.readFileSync(path.join(to, 'content.js'), 'utf8').replace('shadow.append(style, popup, bubble);', hook);
  fs.writeFileSync(path.join(to, 'content.js'), cs);
  const m = JSON.parse(fs.readFileSync(path.join(to, 'manifest.json'), 'utf8'));
  m.host_permissions.push(`http://127.0.0.1:${PORT}/*`);
  fs.writeFileSync(path.join(to, 'manifest.json'), JSON.stringify(m, null, 2));
}
