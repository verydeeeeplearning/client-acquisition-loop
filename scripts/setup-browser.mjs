import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
const require=createRequire(import.meta.url);
const cli=path.join(path.dirname(require.resolve('playwright/package.json')),require('playwright/package.json').bin.playwright);
const result=spawnSync(process.execPath,[cli,'install','chromium'],{stdio:'inherit',env:{...process.env,PLAYWRIGHT_SKIP_BROWSER_GC:'1'}});
process.exitCode=result.status??1;
