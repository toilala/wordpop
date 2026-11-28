import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const src = path.join(root, 'src');
const base = JSON.parse(fs.readFileSync(path.join(root, 'manifest.base.json'), 'utf8'));
const files = ['content.js', 'panel.html', 'panel.js', 'panel.css'];

for (const target of ['chrome', 'firefox']) {
  const out = path.join(root, 'dist', target);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const manifest = structuredClone(base);
  if (target === 'chrome') {
    manifest.background = { service_worker: 'background.js' };
    manifest.minimum_chrome_version = '110';
  } else {
    manifest.background = { scripts: ['background.js'] };
    manifest.browser_specific_settings = {
      gecko_android: { strict_min_version: '142.0' },
      gecko: {
        id: 'wordpop@toilala',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['websiteContent'] }
      }
    };
  }
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  for (const f of [...files, 'background.js']) fs.copyFileSync(path.join(src, f), path.join(out, f));
  fs.cpSync(path.join(src, 'icons'), path.join(out, 'icons'), { recursive: true });
  fs.rmSync(path.join(out, 'icons', 'icon.svg'));
  const zip = path.join(root, 'dist', `wordpop-${manifest.version}-${target}.zip`);
  fs.rmSync(zip, { force: true });
  execFileSync('zip', ['-qr', zip, '.'], { cwd: out });
  console.log('built', zip);
}
