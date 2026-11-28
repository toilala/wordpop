import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { Builder, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { start } from './server.mjs';

process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = '1';
const root = path.resolve(import.meta.dirname, '../..');
const shots = path.join(root, 'test-shots');
fs.mkdirSync(shots, { recursive: true });
const URL_ = 'http://127.0.0.1:8787/';
const FF_UUID = '5c0a3b1e-0000-4000-8000-00000000a0b1';
const results = [];
let hits;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(browser, name, ok, extra = '') {
  results.push({ browser, name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'} [${browser}] ${name}${ok ? '' : ' ' + extra}`);
}

const ST = "(JSON.parse((document.getElementById('wp-host')||{dataset:{}}).dataset.s||'null'))";
const q = (body) => `(function(){ const s=${ST}; ${body} })()`;
const LOADED = q("return s && s.pd==='block' && !/Looking up/.test(s.text) ? s.text : '';");
const POPUP_VISIBLE = q("return !!s && s.pd==='block';");
const BUBBLE_VISIBLE = q("return !!s && s.bd==='flex';");
const POPUP_RECT = q('return s.rect;');
const FAKE_SELECT = (id) => `(function(){ const n=document.getElementById('${id}'); const r=document.createRange(); r.selectNodeContents(n); const x=getSelection(); x.removeAllRanges(); x.addRange(r); document.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,composed:true})); })()`;

async function scenario(b, d) {
  const E = (s) => d.eval(s);
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await E(fn); if (v) return v; await sleep(100); } return await E(fn); };
  const center = async (id) => { const r = await d.rect(id); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r }; };
  const word = async (id) => { const c = await center(id); await d.dbl(c.x, c.y); await sleep(200); };
  const phrase = async (id) => { const c = await center(id); await d.drag(c.r.left + 1, c.y, c.r.right - 1, c.y); await sleep(200); };
  const esc = async () => { await d.key('Escape'); await sleep(200); };

  await d.goto(URL_);
  await sleep(1500);

  let t = '';
  for (let i = 0; i < 4 && !t; i++) { await word('w1'); t = await until(LOADED, 3000); }
  check(b, 'real double-click: definition, phonetic, example', /hello/.test(t) && /Used as a greeting/.test(t) && /həˈləʊ/.test(t) && /Hello, how are you/.test(t), t);
  check(b, 'pronunciation button present', await E(q('return s.audio;')));
  await E("document.dispatchEvent(new CustomEvent('wp-test-audio')); 1");
  let adOk = false;
  for (let i = 0; i < 20 && !adOk; i++) { await sleep(500); adOk = await E(q("return !!(s.ad && /unavailable/i.test(s.al));")); }
  check(b, 'failed audio disables the pronunciation button with a label', adOk, JSON.stringify(await E(q('return s && {ad:s.ad, al:s.al, audio:s.audio, pd:s.pd};'))));
  await d.shot('popup-word');
  await esc();
  check(b, 'Escape closes popup', !(await E(POPUP_VISIBLE)));

  await E(FAKE_SELECT('w6'));
  await sleep(500);
  check(b, 'synthetic page-made mouseup is ignored', !(await E(POPUP_VISIBLE)) && !(await E(BUBBLE_VISIBLE)));

  await word('w4');
  t = await until(LOADED);
  check(b, 'hostile payload shown as literal text', t.includes('<img') && t.includes('<script>'), t);
  check(b, 'hostile payload did not execute', (await E('window.__pwned === undefined')) === true);
  check(b, 'hostile payload created no img/script/b nodes', await E(q('return s.bad===0;')));

  await word('w5');
  t = await until(LOADED);
  check(b, 'unknown word: No results', /No results/.test(t), t);

  await phrase('w2');
  check(b, 'phrase drag: bubble shown, no auto popup', (await E(BUBBLE_VISIBLE)) && !(await E(POPUP_VISIBLE)));
  const bb = await E(q('return s.br;'));
  await d.click(bb.x, bb.y);
  t = await until(LOADED);
  check(b, 'real click on W bubble: wikipedia summary', /populous city/.test(t), t);
  await d.shot('popup-wiki');
  await esc();

  await phrase('w3');
  const bb2 = await E(q('return s.br;'));
  await d.click(bb2.x, bb2.y);
  t = await until(LOADED);
  check(b, 'phrase with no dictionary or Wikipedia result: No results', /No results/.test(t), t);
  await esc();

  await word('w6');
  await sleep(150);
  await word('w7');
  await sleep(2600);
  t = await E(q("return s && s.pd==='block' ? s.text : '';"));
  check(b, 'stale slow response does not overwrite newer lookup', /FAST-RESULT/.test(t) && !/SLOW-RESULT/.test(t), t);
  await esc();

  const before = hits.length;
  for (const id of ['inp', 'ta', 'pw', 'ce']) {
    const c = await center(id);
    await d.dbl(c.x - (id === 'ce' ? 0 : 0), c.y);
    await sleep(300);
    check(b, `selection inside #${id} does not open popup`, !(await E(POPUP_VISIBLE)) && !(await E(BUBBLE_VISIBLE)));
  }
  await sleep(500);
  check(b, 'no network request for text in inputs/password/contenteditable', !hits.slice(before).some((h) => /secret|hello/.test(h)) && hits.length === before, JSON.stringify(hits.slice(before)));
  await E('document.activeElement.blur(); getSelection().removeAllRanges()');

  await E("window.scrollTo(0,0)");
  const c1 = await center('w1');
  await E("(function(){ const n=document.getElementById('w1'); const r=document.createRange(); r.selectNodeContents(n); const x=getSelection(); x.removeAllRanges(); x.addRange(r); })()");
  await sleep(200);
  check(b, 'keyboard selection alone does not auto-open', !(await E(POPUP_VISIBLE)));
  await d.key('AltW');
  t = await until(LOADED);
  check(b, 'keyboard: Alt+W looks up the selection', /Used as a greeting/.test(t), t);
  check(b, 'keyboard: popup receives focus', await E(q('return s.pf;')));
  await esc();
  check(b, 'keyboard: Escape closes focused popup', !(await E(POPUP_VISIBLE)));

  await phrase('w2');
  let focused = false;
  for (let i = 0; i < 25 && !focused; i++) { await d.key('Tab'); await sleep(60); focused = await E(q('return s && s.bf;')); }
  check(b, 'keyboard: Tab reaches the W bubble', focused);
  if (focused) {
    await d.key('Enter');
    t = await until(LOADED);
    check(b, 'keyboard: Enter on bubble opens the lookup', /populous city/.test(t), t);
  }
  await esc();

  await E("document.getElementById('low').scrollIntoView({block:'end'})");
  await sleep(200);
  await word('w8');
  await until(LOADED);
  let r = await E(POPUP_RECT);
  check(b, 'popup inside viewport after scroll', r && r.top >= 0 && r.bottom <= r.h, JSON.stringify(r));
  await d.shot('popup-scrolled-bottom');
  await esc();

  await edgeChecks(b, d, 'desktop');
  await E('window.scrollTo(0,0)');
  await word('w9');
  await until(LOADED);
  r = await E(POPUP_RECT);
  check(b, 'popup inside viewport at right edge', r && r.left >= 0 && r.right <= r.w, JSON.stringify(r));
}


async function edgeChecks(b, d, tag) {
  const E = (x) => d.eval(x);
  const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await E(fn); if (v) return v; await sleep(100); } return await E(fn); };
  for (const [id, label, re] of [['w10', 'long unbroken title', /Pneumono/], ['w11', 'no result', /No results/]]) {
    await E('window.scrollTo(0,0)');
    await d.key('Escape');
    await sleep(250);
    await E(`(function(){ const n=document.getElementById('${id}'); const r=document.createRange(); r.selectNodeContents(n); const x=getSelection(); x.removeAllRanges(); x.addRange(r); })()`);
    await d.key('AltW');
    const t = await until(LOADED);
    const r = await E(POPUP_RECT);
    const w = await E(q('return {sw: s.sw, cw: s.cw};'));
    check(b, `${tag} ${label}: content shown`, re.test(t), t);
    check(b, `${tag} ${label}: popup inside the viewport`, !!r && r.left >= 0 && r.right <= r.w && r.top >= 0 && r.bottom <= r.h, JSON.stringify(r));
    check(b, `${tag} ${label}: no horizontal overflow inside popup`, w.sw <= w.cw + 1, JSON.stringify(w));
    await d.shot(`full-${label.replace(/ /g, '-')}`);
    await d.key('Escape');
    await sleep(200);
  }
}

async function narrow(b, d) {
  const E = (s) => d.eval(s);
  await d.goto(URL_);
  await sleep(1500);
  await E("document.body.style.fontSize='20px'");
  let t = '';
  for (let i = 0; i < 4 && !t; i++) {
    const r = await d.rect('w1');
    await d.dbl(r.left + r.width / 2, r.top + r.height / 2);
    const tt = Date.now();
    while (Date.now() - tt < 3000 && !t) { t = await E(LOADED); await sleep(100); }
  }
  const r = await E(POPUP_RECT);
  check(b, 'narrow/scaled viewport: popup fits horizontally', !!r && r.left >= 0 && r.right <= r.w, JSON.stringify(r));
  check(b, 'narrow/scaled viewport: popup vertically visible', !!r && r.top >= 0 && r.bottom <= r.h, JSON.stringify(r));
  await d.shot('popup-narrow');
  await edgeChecks(b, d, 'narrow');
}

function chromeDriver(page, sfx) {
  const keyMap = {
    Escape: async () => page.keyboard.press('Escape'),
    Tab: async () => page.keyboard.press('Tab'),
    Enter: async () => page.keyboard.press('Enter'),
    AltW: async () => { await page.keyboard.down('Alt'); await page.keyboard.press('KeyW'); await page.keyboard.up('Alt'); },
    ShiftCtrlRight: async () => { await page.keyboard.down('Shift'); await page.keyboard.down('Control'); await page.keyboard.press('ArrowRight'); await page.keyboard.up('Control'); await page.keyboard.up('Shift'); }
  };
  return {
    goto: (u) => page.goto(u), eval: (s) => page.evaluate(s),
    rect: (id) => page.evaluate(`(function(){const r=document.getElementById('${id}').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,width:r.width,height:r.height}})()`),
    dbl: (x, y) => page.mouse.click(x, y, { count: 2 }),
    click: (x, y) => page.mouse.click(x, y),
    drag: async (x1, y1, x2, y2) => { await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 8 }); await page.mouse.up(); },
    key: (k) => keyMap[k](),
    shot: (n) => page.screenshot({ path: path.join(shots, `chrome-${n}${sfx}.png`) })
  };
}

async function launchChrome() {
  return puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, pipe: true, enableExtensions: [path.join(root, 'dist-test/chrome')], args: ['--no-sandbox', '--host-resolver-rules=MAP api.dictionaryapi.dev 127.0.0.1'] });
}

async function chromeRun() {
  const browser = await launchChrome();
  const page = await browser.newPage();
  await page.setViewport({ width: 1000, height: 700 });
  const d = chromeDriver(page, '');
  await scenario('chrome', d);
  const sw = await browser.waitForTarget((t) => t.type() === 'service_worker', { timeout: 5000 }).catch(() => null);
  check('chrome', 'MV3 service worker started', !!sw);
  const id = sw ? new URL(sw.url()).host : null;
  const panel = `chrome-extension://${id}/panel.html`;
  await page.goto(panel); await sleep(400);
  check('chrome', 'panel: recent list hidden and history off by default', (await page.evaluate("document.getElementById('keep').checked")) === false && (await page.evaluate("document.getElementById('recent').hidden")) === true);
  const stored = await sw.worker().then((w) => w.evaluate("chrome.storage.local.get('history')"));
  check('chrome', 'no history stored while opt-in is off', stored.history === undefined, JSON.stringify(stored));
  await d.shot('panel-default');
  await page.evaluate("document.getElementById('keep').click()"); await sleep(300);
  await page.goto(URL_); await sleep(1500);
  const r = await d.rect('w1'); await d.dbl(r.left + r.width / 2, r.top + 5); await sleep(1500);
  await page.goto(panel); await sleep(400);
  const txt = await page.evaluate('document.body.innerText');
  check('chrome', 'panel: opted-in history lists lookups', /hello/i.test(txt), txt);
  await d.shot('panel-history');
  await page.evaluate("document.getElementById('clear').click()"); await sleep(300);
  check('chrome', 'panel: clear empties history', /Nothing yet/.test(await page.evaluate('document.body.innerText')));
  await page.evaluate("document.getElementById('keep').click()"); await sleep(300);
  check('chrome', 'panel: turning history off deletes it', (await sw.worker().then((w) => w.evaluate("chrome.storage.local.get('history')"))).history?.length === 0);
  await page.evaluate("document.getElementById('enabled').click()"); await sleep(300);
  await page.goto(URL_); await sleep(1500);
  const r2 = await d.rect('w1'); await d.dbl(r2.left + r2.width / 2, r2.top + 5); await sleep(1000);
  check('chrome', 'panel: Off switch stops lookups', !(await page.evaluate(POPUP_VISIBLE)));
  await browser.close();

  for (const scheme of ['dark']) {
    const b2 = await launchChrome();
    const p2 = await b2.newPage();
    await p2.setViewport({ width: 1000, height: 700 });
    await p2.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
    const d2 = chromeDriver(p2, '-' + scheme);
    await p2.goto(URL_); await sleep(1500);
    const rr = await d2.rect('w1'); await d2.dbl(rr.left + rr.width / 2, rr.top + 5); await sleep(1500);
    await d2.shot('popup-word');
    await b2.close();
  }

  const b3 = await launchChrome();
  const p3 = await b3.newPage();
  await p3.setViewport({ width: 320, height: 560, deviceScaleFactor: 2 });
  await narrow('chrome-narrow', chromeDriver(p3, '-narrow'));
  await b3.close();
}

async function ffBuild(prefs = {}, size = { width: 1000, height: 800 }) {
  const o = new firefox.Options().setBinary(process.env.FIREFOX_PATH || '/tmp/firefox/firefox').addArguments('-headless');
  o.setPreference('extensions.webextensions.uuids', JSON.stringify({ 'wordpop@toilala': FF_UUID }));
  o.setPreference('network.proxy.type', 1);
  o.setPreference('network.proxy.ssl', '127.0.0.1');
  o.setPreference('network.proxy.ssl_port', 43981);
  o.setPreference('network.proxy.no_proxies_on', 'localhost, 127.0.0.1');
  for (const [k, v] of Object.entries(prefs)) o.setPreference(k, v);
  const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(o).build();
  await driver.manage().window().setRect(size);
  await driver.installAddon(path.join(root, 'dist-test/firefox'), true);
  return driver;
}

function ffDriver(driver, sfx) {
  const A = () => driver.actions({ async: true });
  const keyMap = {
    Escape: () => A().sendKeys(Key.ESCAPE).perform(),
    Tab: () => A().sendKeys(Key.TAB).perform(),
    Enter: () => A().sendKeys(Key.ENTER).perform(),
    AltW: () => A().keyDown(Key.ALT).sendKeys('w').keyUp(Key.ALT).perform(),
    ShiftCtrlRight: () => A().keyDown(Key.SHIFT).keyDown(Key.CONTROL).sendKeys(Key.ARROW_RIGHT).keyUp(Key.CONTROL).keyUp(Key.SHIFT).perform()
  };
  return {
    goto: (u) => driver.get(u), eval: (s) => driver.executeScript('return ' + String(s).trim()),
    rect: (id) => driver.executeScript(`const r=document.getElementById('${id}').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,width:r.width,height:r.height}`),
    dbl: (x, y) => A().move({ x: Math.round(x), y: Math.round(y) }).doubleClick().perform(),
    click: (x, y) => A().move({ x: Math.round(x), y: Math.round(y) }).click().perform(),
    drag: async (x1, y1, x2, y2) => { const vw = await driver.executeScript('return document.documentElement.clientWidth'); let [sx, ex] = [Math.round(x1), Math.round(x2)]; if (x2 > vw - 30) { sx = Math.min(Math.round(x2) + 3, vw - 1); ex = Math.round(x1) - 1; } await A().move({ x: sx, y: Math.round(y1) }).press().move({ x: ex, y: Math.round(y2), duration: 300 }).pause(150).release().perform(); },
    key: (k) => keyMap[k](),
    shot: async (n) => fs.writeFileSync(path.join(shots, `firefox-${n}${sfx}.png`), await driver.takeScreenshot(), 'base64')
  };
}

async function ffRun() {
  let driver = await ffBuild({ 'layout.css.prefers-color-scheme.content-override': 1 });
  await scenario('firefox', ffDriver(driver, ''));
  let panelOk = false;
  try {
    await driver.setContext(firefox.Context.CHROME);
    await driver.executeScript(`gBrowser.selectedTab = gBrowser.addTab('moz-extension://${FF_UUID}/panel.html', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });`);
    await driver.setContext(firefox.Context.CONTENT);
    await sleep(1000);
    const handles = await driver.getAllWindowHandles();
    await driver.switchTo().window(handles[handles.length - 1]);
    const url = await driver.getCurrentUrl();
    const txt = await driver.executeScript('return document.body.innerText');
    panelOk = url.startsWith('moz-extension://') && /WordPop Pro/.test(txt);
    if (panelOk) {
      const d = ffDriver(driver, '');
      await d.shot('panel-default');
      await driver.executeScript("document.getElementById('keep').click()");
      await sleep(300);
      check('firefox', 'panel (real moz-extension page): history opt-in reveals recent list', (await driver.executeScript("return !document.getElementById('recent').hidden")) === true);
      await driver.executeScript("document.getElementById('keep').click()");
    }
  } catch (e) { console.log('  firefox panel route error:', String(e).slice(0, 200)); }
  check('firefox', 'panel page opened and rendered in Firefox runtime', panelOk);
  await driver.quit();

  driver = await ffBuild({ 'layout.css.prefers-color-scheme.content-override': 0 });
  const dd = ffDriver(driver, '-dark');
  await dd.goto(URL_); await sleep(1500);
  const r = await dd.rect('w1'); await dd.dbl(r.left + r.width / 2, r.top + 5); await sleep(1500);
  await dd.shot('popup-word');
  await driver.quit();

  driver = await ffBuild({ 'layout.css.devPixelsPerPx': '3.0' });
  await narrow('firefox-zoom300', ffDriver(driver, '-zoom300'));
  await driver.quit();
}

const started = await start();
hits = started.hits;
try {
  for (const fn of [chromeRun, ffRun]) {
    try { await fn(); } catch (e) { check('harness', String(e).slice(0, 300), false, String(e)); }
  }
} finally { started.srv.close(); }
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
