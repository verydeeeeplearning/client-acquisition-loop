import { pathToFileURL } from 'node:url';
import { prepareBookletMcpFixture } from '../packages/runtime/booklet-fixture.mjs';
import { requireValue, safeError } from '../packages/core/util.mjs';

export async function main(argv = process.argv.slice(2), env = process.env) {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    requireValue(['--case', '--data-dir', '--public-base-url', '--initial-user-check'].includes(argv[i]) && argv[i + 1] && !argv[i + 1].startsWith('--'), 'Expected a supported fixture option and value');
    requireValue(!Object.hasOwn(options, argv[i]), 'Duplicate fixture option');
    options[argv[i]] = argv[i + 1];
  }
  return prepareBookletMcpFixture({ cases: options['--case'] ? options['--case'].split(',') : undefined, dataDir: options['--data-dir'], publicBaseUrl: options['--public-base-url'], initialUserCheck: options['--initial-user-check'] === undefined ? 0 : Number(options['--initial-user-check']), env });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(result => console.log(JSON.stringify(result, null, 2)), error => { console.error(safeError(error)); process.exitCode = 1; });
