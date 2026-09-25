// The CAL MCP server for one booklet-v1 campaign (system design v0.7, section 8.1).
// scripts/mcp-server.mjs connects it to stdio; tests call handle() directly.
import pkg from '../../package.json' with { type: 'json' };
import { requireValue } from '../core/util.mjs';
import { validateConfig } from '../core/config.mjs';
import { createPrepService } from '../prep/service.mjs';
import { createMcpServer } from './protocol.mjs';
import { createCalTools } from './tools.mjs';

const INSTRUCTIONS = [
  '고객확보 Loop의 책자 준비 도구다.',
  'next_work가 발급한 처리권이 있는 업체만 처리하고, 결과는 처리권으로만 기록한다.',
  '발송, 발송 한도, 연락 중지 해제, 마스터 콘텐츠 변경 도구는 없다. 개선 의견은 propose_improvement로 남긴다.',
].join(' ');

export async function createCalMcpServer({ db, config, dataDir, env = {}, clock = () => new Date(), prepOptions = {}, log = () => {} }) {
  validateConfig(config);
  requireValue(config.releases.proposal_format === 'booklet-v1', 'The CAL MCP server serves booklet-v1 campaigns only', 'CONFIG_REQUIRED');
  requireValue(config.mode === 'fixture' || (env.CAL_DEPLOYMENT_ROLE === 'mac_mini_production_worker' && config.enabled === true), 'Outside fixture mode the MCP server needs the Mac production role and an enabled campaign', 'WORKER_ROLE_REQUIRED');
  const prep = createPrepService({ db, dataDir, env, clock, masterDirectory: config.master?.directory, campaignId: config.campaign_id, mode: config.mode, ...prepOptions });
  const master = await prep.master();
  return createMcpServer({ name: 'client-acquisition-loop', version: pkg.version, instructions: INSTRUCTIONS, tools: createCalTools({ db, config, prep, master, clock }), log });
}
