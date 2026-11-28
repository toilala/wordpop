'use strict';
const test = require('node:test');
const assert = require('node:assert');

const store = {};
const calls = [];
globalThis.chrome = {
  storage: { local: {
    async get(k) {
      if (k === null) return { ...store };
      const keys = Array.isArray(k) ? k : [k];
      return Object.fromEntries(keys.filter((x) => x in store).map((x) => [x, store[x]]));
    },
    async set(o) { Object.assign(store, o); },
    async remove(ks) { ks.forEach((k) => delete store[k]); }
  } },
  runtime: { onMessage: { addListener() {} }, getURL: (p) => 'chrome-extension://abc/' + p }
};

const bg = require('../src/background.js');
const clear = () => { Object.keys(store).forEach((k) => delete store[k]); };
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

function route(routes) {
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, opts });
    for (const [prefix, handler] of routes) {
      if (url.startsWith(prefix)) {
        const out = typeof handler === 'function' ? await handler() : handler;
        if (out === 'reject') throw new TypeError('network down');
        if (out === 'abort') { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
        if (out === 'badjson') return { ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } };
        if (out === null) return { ok: false, status: 404 };
        if (typeof out === 'number') return { ok: false, status: out };
        return { ok: true, status: 200, json: async () => out };
      }
    }
    return { ok: false, status: 404 };
  };
}
const D = 'https://api.dictionaryapi.dev';
const W = 'https://en.wikipedia.org';
const dictOk = [{ word: 'run', phonetic: '/rʌn/', phonetics: [{ audio: 'https://api.dictionaryapi.dev/media/run.mp3' }],
  meanings: [{ partOfSpeech: 'verb', definitions: [{ definition: 'to move fast' }] }] }];
const wikiOk = { type: 'standard', title: 'Run', extract: 'A page.' };

test('normalize', () => {
  assert.strictEqual(bg.normalize('  a \n b  '), 'a b');
  assert.strictEqual(bg.normalize({}), '');
});

test('dict result: audio allowlist (https and host), max 3 meanings', async () => {
  clear();
  route([[D, [{ word: 'run', phonetics: [{ audio: 'http://api.dictionaryapi.dev/x.mp3' }, { audio: 'https://evil.example/x.mp3' }, { audio: 'javascript:alert(1)' }, { audio: 'https://api.dictionaryapi.dev/media/x.mp3' }],
    meanings: [1, 2, 3, 4].map((i) => ({ partOfSpeech: 'verb', definitions: [{ definition: 'd' + i }] })) }]]]);
  const r = await bg.lookup('Run');
  assert.strictEqual(r.type, 'dict');
  assert.strictEqual(r.entry.audio, 'https://api.dictionaryapi.dev/media/x.mp3');
  assert.strictEqual(r.entry.meanings.length, 3);
});

test('requests omit credentials and referrer', async () => {
  assert.ok(calls.length > 0);
  calls.forEach((c) => { assert.strictEqual(c.opts.credentials, 'omit'); assert.strictEqual(c.opts.referrerPolicy, 'no-referrer'); });
});

test('cache hit, case-insensitive, no network', async () => {
  route([]);
  const n = calls.length;
  const r = await bg.lookup('RUN');
  assert.ok(r.ok && r.fromCache);
  assert.strictEqual(calls.length, n);
});

for (const mode of ['reject', 'abort', 'badjson', 500, 429]) {
  test(`dictionary failure (${mode}) falls through to Wikipedia`, async () => {
    clear();
    route([[D, mode], [W, wikiOk]]);
    const r = await bg.lookup('run');
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.type, 'wiki');
  });
  test(`wikipedia failure (${mode}) is a network error when the dictionary misses`, async () => {
    clear();
    route([[D, null], [W, mode]]);
    const r = await bg.lookup('hola');
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'network');
  });
}

test('all providers failing is a network error and nothing is cached', async () => {
  clear();
  route([[D, 'reject'], [W, 'abort']]);
  const r = await bg.lookup('hello');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'network');
  assert.strictEqual(Object.keys(store).length, 0);
});

test('a clean miss everywhere is none, not network', async () => {
  clear();
  route([[D, null], [W, null]]);
  const r = await bg.lookup('qqq');
  assert.strictEqual(r.error, 'none');
  assert.ok(!('translateOff' in r));
});

test('one failing provider and clean misses elsewhere reports network', async () => {
  clear();
  route([[D, 'reject'], [W, null]]);
  assert.strictEqual((await bg.lookup('qqq')).error, 'network');
});

const malformed = [null, 'str', 7, [], {}, [null], [[]], [{}], [{ meanings: null }], [{ meanings: [null] }],
  [{ meanings: [{ definitions: null }] }], [{ meanings: [{ definitions: [null] }] }], [{ meanings: [{ definitions: [{ definition: 5 }] }] }],
  [{ word: 'x', phonetics: 'nope', meanings: [{ definitions: [{ definition: 'ok' }] }] }],
  [{ word: 'x', phonetics: [null, 3, { audio: {} }], meanings: [{ definitions: [{ definition: 'ok' }] }] }]];
test('malformed dictionary payloads never throw', async () => {
  for (const payload of malformed) {
    clear();
    route([[D, payload], [W, null]]);
    const r = await bg.lookup('thing');
    assert.ok(typeof r.ok === 'boolean');
  }
});

test('malformed wiki payloads never throw', async () => {
  for (const payload of [null, 'x', [], {}, { type: 'standard' }, { type: 'standard', extract: 5 }, { type: 'disambiguation', extract: 'x' }]) {
    assert.strictEqual(bg.shapeWiki(payload), null);
  }
});

test('oversized and hostile fields are clipped and stay plain strings', async () => {
  clear();
  route([[D, null], [W, { type: 'standard', title: '<img src=x onerror=1>'.repeat(500), extract: 'e'.repeat(5000) }]]);
  const r = await bg.lookup('big phrase');
  assert.ok(r.entry.extract.length <= 800 && r.entry.title.length <= 200);
  assert.ok(r.entry.title.startsWith('<img'));
});

test('input limits are enforced in the background too', async () => {
  clear();
  route([]);
  const n = calls.length;
  assert.strictEqual((await bg.lookup('a'.repeat(301))).ok, false);
  assert.strictEqual((await bg.lookup(null)).ok, false);
  assert.strictEqual((await bg.lookup({})).ok, false);
  assert.strictEqual(calls.length, n);
});

test('history is off by default and records nothing', async () => {
  clear();
  route([[D, dictOk]]);
  await bg.lookup('plain');
  await tick();
  assert.strictEqual(store.history, undefined);
});

test('history opted in: recorded, deduped, capped', async () => {
  clear();
  await bg.panelAction('keep-on');
  route([[D, dictOk]]);
  for (let i = 0; i < 40; i++) await bg.lookup('w' + i);
  await bg.lookup('w5');
  await tick();
  const r = await bg.panelAction('get');
  assert.strictEqual(r.history.length, 30);
  assert.strictEqual(r.history[0], 'w5');
});

test('switching history off while a lookup is in flight leaves no history', async () => {
  clear();
  await bg.panelAction('keep-on');
  let release;
  const gate = new Promise((r) => { release = r; });
  route([[D, async () => { await gate; return dictOk; }]]);
  const pending = bg.lookup('inflight');
  await tick();
  const off = bg.panelAction('keep-off');
  release();
  await Promise.all([pending, off]);
  await tick(50);
  assert.deepStrictEqual(store.history, []);
  assert.strictEqual(store.keepHistory, false);
  await bg.lookup('later');
  await tick();
  assert.deepStrictEqual(store.history, []);
});

test('clear-recent during lookups never re-adds old entries after clear', async () => {
  clear();
  await bg.panelAction('keep-on');
  route([[D, dictOk]]);
  await bg.lookup('one');
  await bg.lookup('two');
  await tick();
  await bg.panelAction('clear-recent');
  assert.deepStrictEqual(store.history, []);
  assert.strictEqual(store.keepHistory, true);
});

test('clear-all removes the cache and the history', async () => {
  clear();
  await bg.panelAction('keep-on');
  route([[D, dictOk]]);
  await bg.lookup('alpha');
  await tick();
  assert.ok(Object.keys(store).some((k) => k.startsWith('wp_')));
  const r = await bg.panelAction('clear-all');
  assert.ok(!Object.keys(store).some((k) => k.startsWith('wp_')));
  assert.deepStrictEqual(r.history, []);
});

test('panel actions refuse unknown actions and content-script senders', async () => {
  assert.strictEqual((await bg.panelAction('nope')).ok, false);
  let answer;
  const handled = bg.onMessage({ type: 'panel', action: 'clear-all' }, { tab: { id: 1 }, url: 'https://evil.example/page' }, (r) => { answer = r; });
  assert.strictEqual(handled, false);
  assert.strictEqual(answer, undefined);
  const ok = bg.onMessage({ type: 'panel', action: 'get' }, { url: 'chrome-extension://abc/panel.html' }, () => {});
  assert.strictEqual(ok, true);
});

test('clear-all while a lookup is in flight: nothing is cached or recorded afterwards', async () => {
  clear();
  await bg.panelAction('keep-on');
  let release;
  const gate = new Promise((r) => { release = r; });
  route([[D, async () => { await gate; return dictOk; }]]);
  const pending = bg.lookup('inflight2');
  await tick();
  const cleared = bg.panelAction('clear-all');
  release();
  const res = await pending;
  await cleared;
  await tick(50);
  assert.strictEqual(res.ok, true);
  assert.ok(!Object.keys(store).some((k) => k.startsWith('wp_')));
  assert.deepStrictEqual(store.history, []);
});

test('lookups after clear-all cache and record normally again', async () => {
  route([[D, dictOk]]);
  await bg.lookup('fresh');
  await tick();
  assert.ok(Object.keys(store).some((k) => k.startsWith('wp_')));
  assert.deepStrictEqual(store.history, ['fresh']);
});

test('clear-all racing a lookup that already finished its fetch', async () => {
  clear();
  await bg.panelAction('keep-on');
  route([[D, dictOk]]);
  const results = await Promise.all([bg.lookup('a1'), bg.lookup('a2'), bg.panelAction('clear-all'), bg.lookup('a3')]);
  await tick(50);
  const cached = Object.keys(store).filter((k) => k.startsWith('wp_'));
  assert.ok(cached.every((k) => k === 'wp_a3'), JSON.stringify(cached));
  assert.ok(results.every((r) => r.ok));
});


