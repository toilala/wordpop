'use strict';

const api = globalThis.browser || globalThis.chrome;

const CACHE_PREFIX = 'wp_';
const HISTORY_KEY = 'history';
const KEEP_KEY = 'keepHistory';
const HISTORY_MAX = 30;
const CACHE_MAX = 500;
const TIMEOUT_MS = 8000;
const MAX_QUERY = 300;
const MAX_TEXT = 800;
const AUDIO_HOSTS = ['api.dictionaryapi.dev'];
const DICT_API = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const WIKI_API = 'https://en.wikipedia.org/api/rest_v1/page/summary/';

function normalize(text) {
  return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
}

function cacheKey(query) {
  return CACHE_PREFIX + query.toLowerCase();
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function clip(v, n = MAX_TEXT) {
  if (typeof v !== 'string') return '';
  if (v.length <= n) return v;
  const cut = v.slice(0, n - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.]+$/, '') + '…';
}

async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('http ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function safeAudio(u) {
  if (typeof u !== 'string') return false;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && AUDIO_HOSTS.includes(url.hostname);
  } catch (e) {
    return false;
  }
}

function shapeDict(entry, query) {
  if (!isObject(entry) || !Array.isArray(entry.meanings)) return null;
  const phonetics = Array.isArray(entry.phonetics) ? entry.phonetics.filter(isObject) : [];
  const audio = phonetics.map((p) => p.audio).find(safeAudio) || '';
  const phonetic = clip(entry.phonetic, 100) || clip(phonetics.map((p) => p.text).find((t) => typeof t === 'string' && t), 100);
  const meanings = entry.meanings
    .filter((m) => isObject(m) && Array.isArray(m.definitions) && isObject(m.definitions[0]) && typeof m.definitions[0].definition === 'string' && m.definitions[0].definition)
    .slice(0, 3)
    .map((m) => ({
      pos: clip(m.partOfSpeech, 40),
      definition: clip(m.definitions[0].definition),
      example: clip(m.definitions[0].example)
    }));
  if (!meanings.length) return null;
  return { word: clip(entry.word, 100) || query, phonetic, audio, meanings };
}

function shapeWiki(json) {
  if (!isObject(json) || json.type !== 'standard' || typeof json.extract !== 'string' || !json.extract) return null;
  return { title: clip(json.title, 200), extract: clip(json.extract) };
}

let generation = 0;

async function attempt(fn) {
  try {
    return { value: await fn(), failed: false };
  } catch (e) {
    return { value: null, failed: true, error: e };
  }
}

async function lookup(text) {
  const query = normalize(text);
  if (!query || query.length > MAX_QUERY) return { ok: false, error: 'empty' };
  const gen = generation;

  const key = cacheKey(query);
  const cached = (await api.storage.local.get(key))[key];
  if (isObject(cached) && cached.type) {
    remember(query, gen);
    return { ok: true, fromCache: true, ...cached };
  }

  let failed = false;
  let data = null;

  if (!query.includes(' ')) {
    const r = await attempt(async () => {
      const json = await fetchJson(DICT_API + encodeURIComponent(query.toLowerCase()));
      return shapeDict(Array.isArray(json) ? json[0] : null, query);
    });
    failed = failed || r.failed;
    if (r.value) data = { type: 'dict', entry: r.value };
  }
  if (!data) {
    const r = await attempt(async () => shapeWiki(await fetchJson(WIKI_API + encodeURIComponent(query.replace(/ /g, '_')))));
    failed = failed || r.failed;
    if (r.value) data = { type: 'wiki', entry: r.value };
  }
  if (!data) return { ok: false, error: failed ? 'network' : 'none' };
  await storeResult(key, data, gen);
  remember(query, gen);
  return { ok: true, ...data };
}

let historyQueue = Promise.resolve();
function inHistoryQueue(fn) {
  const run = historyQueue.then(fn, fn);
  historyQueue = run.catch(() => {});
  return run;
}

function storeResult(key, data, gen) {
  return inHistoryQueue(async () => {
    if (gen !== generation) return;
    await api.storage.local.set({ [key]: data });
    await trimCache();
  }).catch(() => {});
}

function remember(query, gen) {
  return inHistoryQueue(async () => {
    if (gen !== generation) return;
    const store = await api.storage.local.get([KEEP_KEY, HISTORY_KEY]);
    if (store[KEEP_KEY] !== true) return;
    const history = Array.isArray(store[HISTORY_KEY]) ? store[HISTORY_KEY] : [];
    const next = [query, ...history.filter((h) => h.toLowerCase() !== query.toLowerCase())].slice(0, HISTORY_MAX);
    await api.storage.local.set({ [HISTORY_KEY]: next });
  }).catch(() => {});
}

function panelAction(action) {
  if (action === 'clear-all') generation++;
  return inHistoryQueue(async () => {
    if (action === 'keep-on') {
      await api.storage.local.set({ [KEEP_KEY]: true });
    } else if (action === 'keep-off') {
      await api.storage.local.set({ [KEEP_KEY]: false, [HISTORY_KEY]: [] });
    } else if (action === 'clear-recent') {
      await api.storage.local.set({ [HISTORY_KEY]: [] });
    } else if (action === 'clear-all') {
      const all = await api.storage.local.get(null);
      const keys = Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX));
      await api.storage.local.remove(keys);
      await api.storage.local.set({ [HISTORY_KEY]: [] });
    } else if (action !== 'get') {
      return { ok: false };
    }
    const s = await api.storage.local.get([KEEP_KEY, HISTORY_KEY, 'enabled']);
    return { ok: true, keep: s[KEEP_KEY] === true, history: Array.isArray(s[HISTORY_KEY]) ? s[HISTORY_KEY] : [], enabled: s.enabled !== false };
  });
}

async function trimCache() {
  const all = await api.storage.local.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX));
  if (keys.length > CACHE_MAX) {
    await api.storage.local.remove(keys.slice(0, keys.length - CACHE_MAX));
  }
}

function fromOwnPage(sender) {
  return !!(sender && typeof sender.url === 'string' && sender.url.startsWith(api.runtime.getURL('')));
}

function onMessage(req, sender, sendResponse) {
  if (!isObject(req)) return false;
  if (req.type === 'lookup' && typeof req.word === 'string') {
    lookup(req.word).then(sendResponse, () => sendResponse({ ok: false, error: 'network' }));
    return true;
  }
  if (req.type === 'panel' && typeof req.action === 'string' && fromOwnPage(sender)) {
    panelAction(req.action).then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  return false;
}

if (api && api.runtime && api.runtime.onMessage) {
  api.runtime.onMessage.addListener(onMessage);
}

if (typeof module !== 'undefined') {
  module.exports = { normalize, shapeDict, shapeWiki, lookup, panelAction, onMessage };
}
