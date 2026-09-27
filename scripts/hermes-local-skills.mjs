import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BOOKLET_SKILLS, ownedWrite } from '../integrations/hermes/sync.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const names = ['client-acquisition-loop', ...BOOKLET_SKILLS];

export async function installLocalSkills(home) {
  if (!path.isAbsolute(home ?? '')) throw new Error('An absolute --home path is required');
  const stat = await fs.stat(home);
  if (!stat.isDirectory()) throw new Error('The Hermes home must be a directory');
  for (const name of names) {
    const content = await fs.readFile(path.join(root, 'integrations', 'hermes', 'skills', name, 'SKILL.md'), 'utf8');
    await ownedWrite(path.join(home, 'skills', name, 'SKILL.md'), content);
  }
  return { home, skills: names };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const index = process.argv.indexOf('--home');
  installLocalSkills(index < 0 ? null : process.argv[index + 1]).then(result => console.log(JSON.stringify(result, null, 2)), error => { console.error(error.message); process.exitCode = 1; });
}
