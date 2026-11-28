(function () {
  'use strict';
  const api = globalThis.browser || globalThis.chrome;
  const list = document.getElementById('list');
  const toggle = document.getElementById('enabled');
  const keep = document.getElementById('keep');
  const recent = document.getElementById('recent');
  const note = document.getElementById('note');

  function act(action) {
    return api.runtime.sendMessage({ type: 'panel', action }).then((r) => {
      if (r && r.ok) draw(r);
      return r;
    });
  }

  function draw(r) {
    toggle.checked = r.enabled;
    keep.checked = r.keep;
    recent.hidden = !r.keep;
    list.replaceChildren();
    if (!r.history.length) {
      const d = document.createElement('div');
      d.className = 'empty';
      d.textContent = 'Nothing yet.';
      list.append(d);
      return;
    }
    r.history.forEach((w) => {
      const d = document.createElement('div');
      d.className = 'item';
      d.textContent = w;
      list.append(d);
    });
  }

  act('get');
  toggle.addEventListener('change', () => api.storage.local.set({ enabled: toggle.checked }));
  keep.addEventListener('change', () => act(keep.checked ? 'keep-on' : 'keep-off'));
  document.getElementById('clear').addEventListener('click', () => act('clear-recent'));
  document.getElementById('clearall').addEventListener('click', () => {
    act('clear-all').then(() => { note.textContent = 'Cleared.'; });
  });
})();
