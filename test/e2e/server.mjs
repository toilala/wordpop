import http from 'node:http';
export function start(port = 8787) {
  const hits = [];
  const page = `<!doctype html><meta charset=utf-8><title>t</title>
<style>body{font:18px/1.6 Georgia,serif;max-width:640px;margin:40px auto;padding:0 20px}</style>
<body><p id="p1">A <span id="w1">hello</span> from the page. Visit <span id="w2">New York City</span> soon, or say <span id="w3">hola mundo</span>.</p>
<p>Hostile word: <span id="w4">xssword</span> and unknown <span id="w5">zzzzqq</span> and slow <span id="w6">slowword</span> and fast <span id="w7">fastword</span>.</p>
<p><input id="inp" value="hello"> <textarea id="ta">hello</textarea> <input id="pw" type="password" value="secretpw"> <div id="ce" contenteditable="true">secretedit</div></p>
<div style="height:2000px"></div><p id="low">Far below: <span id="w8">hello</span></p>
<div style="position:absolute;right:6px;top:420px"><span id="w10">long wiki title</span></div>
<div style="position:absolute;right:6px;top:470px"><span id="w11">hola mundo</span></div>
<div style="position:absolute;right:0;top:300px" id="edge">edge <span id="w9">hello</span></div></body>`;
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const j = (code, obj, delay = 0) => setTimeout(() => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); }, delay);
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page); }
    hits.push(u.pathname + u.search);
    const w = decodeURIComponent(u.pathname.split('/')[2] || '').toLowerCase();
    if (u.pathname.startsWith('/dict/')) {
      if (w === 'hello') return j(200, [{ word: 'hello', phonetic: '/həˈləʊ/', phonetics: [{ audio: 'https://api.dictionaryapi.dev/media/pronunciations/en/hello-au.mp3' }], meanings: [
        { partOfSpeech: 'interjection', definitions: [{ definition: 'Used as a greeting.', example: 'Hello, how are you?' }] },
        { partOfSpeech: 'noun', definitions: [{ definition: 'An utterance of "hello".' }] }] }]);
      if (w === 'secretpw' || w === 'secretedit') return j(200, [{ word: w, meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'LEAKED' }] }] }]);
      if (w === 'xssword') return j(200, [{ word: '<img src=x onerror="window.__pwned=1">', meanings: [{ partOfSpeech: '<b>noun</b>', definitions: [{ definition: '<script>window.__pwned=1</script>text' }] }] }]);
      if (w === 'slowword') return j(200, [{ word: 'slowword', meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'SLOW-RESULT' }] }] }], 1500);
      if (w === 'fastword') return j(200, [{ word: 'fastword', meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'FAST-RESULT' }] }] }]);
      return j(404, {});
    }
    if (u.pathname.startsWith('/wiki/')) {
      if (w === 'long_wiki_title') return j(200, { type: 'standard', title: 'Pneumonoultramicroscopicsilicovolcanoconiosis'.repeat(3), extract: 'https://example.com/a/very/long/unbroken/path/that/keeps/going/and/going/and/going/and/going/forever' });
      if (w === 'new_york_city') return j(200, { type: 'standard', title: 'New York City', extract: 'The most populous city in the United States.' });
      return j(404, {});
    }
    j(404, {});
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r({ srv, hits })));
}
