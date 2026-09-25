// Master content commands:
//   node scripts/master.mjs check           validate master/*.yaml and report usable content per mode
//   node scripts/master.mjs docs            regenerate docs/master/*.md from the YAML
//   node scripts/master.mjs docs --check    fail when docs/master is stale
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadMaster, usableMaster } from '../packages/master/index.mjs';
import { renderMasterDocs } from '../packages/master/markdown.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const docsDirectory = path.join(root, 'docs', 'master');

export async function main(argv = process.argv.slice(2)) {
  const [command, ...flags] = argv;
  const master = await loadMaster();
  if (command === 'check') {
    const modes = Object.fromEntries(['fixture', 'dry_run'].map(mode => {
      const usable = usableMaster(master, { mode });
      return [mode, { cards: usable.cards.map(card => card.id), features: usable.features.length, excluded: usable.excluded.length, issues: usable.issues }];
    }));
    return { valid: true, content_hash: master.content_hash, versions: master.versions, modes };
  }
  if (command === 'docs') {
    const docs = renderMasterDocs(master);
    const stale = [];
    for (const [name, content] of Object.entries(docs)) {
      const file = path.join(docsDirectory, name);
      const current = await fs.readFile(file, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });
      if (current === content) continue;
      stale.push(name);
      if (!flags.includes('--check')) await fs.writeFile(file, content);
    }
    if (flags.includes('--check') && stale.length) throw Object.assign(new Error(`Stale master docs: ${stale.join(', ')}. Run node scripts/master.mjs docs`), { code: 'STALE_DOCS' });
    return { written: flags.includes('--check') ? [] : stale, checked: Object.keys(docs) };
  }
  throw new Error('Usage: node scripts/master.mjs check | docs [--check]');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
