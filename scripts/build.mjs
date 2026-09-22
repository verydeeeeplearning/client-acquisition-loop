import {syntaxCheck} from './check.mjs';
import fs from 'node:fs/promises';
import {createApp} from '../apps/portal/app.mjs';
import {createServiceFromEnv} from '../packages/runtime/bootstrap.mjs';
const syntax=await syntaxCheck();
// Native ESM is shipped as source. Import the public and worker entry contracts
// without starting a listener, opening a production DB, or registering schedules.
if(typeof createApp!=='function'||typeof createServiceFromEnv!=='function')throw new Error('Entry contracts unavailable');
const contract=JSON.parse(await fs.readFile(new URL('../release.contract.json',import.meta.url),'utf8'));
console.log(JSON.stringify({build:'native-esm',...syntax,contract}));
