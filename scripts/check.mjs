import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const root=fileURLToPath(new URL('../',import.meta.url));
export async function syntaxCheck(){
 if(Number(process.versions.node.split('.')[0])!==24)throw new Error('Node 24 is required. Use the version in .node-version.');
 const files=[];
 async function walk(folder){for(const item of await fs.readdir(folder,{withFileTypes:true})){const full=path.join(folder,item.name);if(item.isDirectory())await walk(full);else if(item.name.endsWith('.mjs'))files.push(full);}}
 for(const dir of ['apps','api','packages','scripts','integrations','tests'])await walk(path.join(root,dir));
 for(const file of files){const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});if(result.status!==0)throw new Error(result.stderr||'Syntax check failed: '+file);}
 const jsonFiles=['package.json','release.contract.json','config/campaign.example.json','config/runtime.mac-mini.example.json','config/scoring.default.json','config/taxonomy.default.json','config/pain-hypotheses.default.json','config/message-cards.v1.json','fixtures/product-release.json','fixtures/accounts.json','fixtures/booklet/samples.json'];
 for(const file of jsonFiles)JSON.parse(await fs.readFile(path.join(root,file),'utf8'));
 return {syntax_files:files.length,json_files:jsonFiles.length,node:process.versions.node};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(await syntaxCheck()));const tests=(await fs.readdir(path.join(root,'tests'))).filter(x=>x.endsWith('.test.mjs')).sort().map(x=>path.join(root,'tests',x));const harnessTests=(await fs.readdir(path.join(root,'references','orchard-proposal-harness','tests'))).filter(x=>x.endsWith('.test.mjs')).sort().map(x=>path.join(root,'references','orchard-proposal-harness','tests',x));const result=spawnSync(process.execPath,['--test','--test-concurrency=1',...tests,...harnessTests],{stdio:'inherit',cwd:root});process.exitCode=result.status??1;}catch(error){console.error(error.message);process.exitCode=1;}
}
