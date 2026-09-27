import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeBooklet } from '../packages/booklet/domain/compose.mjs';
import { checkRenderedBooklet } from '../packages/booklet/application/check-booklet.mjs';
import { AssetResolver } from '../packages/booklet/infrastructure/asset-resolver.mjs';
import { MarkdownFeatureLedger } from '../packages/booklet/infrastructure/markdown-feature-ledger.mjs';
import { PlaywrightRenderer } from '../packages/booklet/infrastructure/playwright-renderer.mjs';
import { YamlPackRepository } from '../packages/booklet/infrastructure/yaml-pack-repository.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cases = [
  ['EB1', 'hufshs', 'EB1-hufshs'],
  ['EB1', 'fictional-academy-149', 'EB1-fictional-academy-149'],
  ['EB1', 'fictional-academy-fallback', 'EB1-fictional-academy-fallback'],
  ['B3', 'coffeenie', 'B3-coffeenie'],
];
const normalizeHtml = html => html.replace(/data:[a-z0-9.+/-]+;base64,[A-Za-z0-9+/=]+/gi, 'data:<omitted>');
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const assets = new AssetResolver({ root, storeManagerRoot: process.env.CAL_STOREMANAGER_ROOT || undefined });
const missing = await assets.missing();
if (missing.length) throw new Error(`Missing booklet assets: ${missing.map(item => item.file).join(', ')}`);

const work = await fs.mkdtemp(path.join(os.tmpdir(), 'cal-booklet-fixtures-'));
try {
  const packs = new YamlPackRepository({ root });
  const featureLedger = new MarkdownFeatureLedger({ root });
  const renderer = new PlaywrightRenderer({ root, fontPath: assets.font, cacheDir: path.join(work, 'cache'), executablePath: process.env.CAL_BROWSER_EXECUTABLE, assetRoots: assets.roots });
  const results = [];
  for (const [cardId, profileName, name] of cases) {
    const { pack, card, assets: cardAssets } = await packs.loadCard(cardId);
    const profile = JSON.parse(await fs.readFile(path.join(root, 'fixtures/booklet/profiles', `${profileName}.json`), 'utf8'));
    const { ir } = composeBooklet({ pack, card, profile, assets: { ...cardAssets, shared: assets.shared } });
    const rendered = await renderer.render(ir, path.join(work, name));
    const check = await checkRenderedBooklet({ ir, rendered }, { featureLedger });
    const unexpected = check.errors.filter(error => !(name === 'B3-coffeenie' && error.rule === '고객 브랜드 층' && error.where === 'company.brand_design'));
    if (unexpected.length) throw new Error(`${name} has new deterministic check errors: ${JSON.stringify(unexpected)}`);
    results.push({ name, rendered, check });
  }
  for (const { name, rendered, check } of results) {
    const dir = path.join(root, 'fixtures/booklet/render', name);
    await fs.writeFile(path.join(dir, 'booklet.normalized.html'), normalizeHtml(await fs.readFile(rendered.files.html, 'utf8')));
    await fs.writeFile(path.join(dir, 'metrics.json'), json(rendered.metrics));
    await fs.writeFile(path.join(dir, 'theme.json'), json(rendered.theme));
    await fs.writeFile(path.join(dir, 'check.json'), json(check));
    process.stdout.write(`${name}: ${check.errors.length} errors\n`);
  }
} finally {
  await fs.rm(work, { recursive: true, force: true });
}
