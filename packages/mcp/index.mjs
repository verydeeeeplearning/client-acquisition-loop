// The CAL MCP server (system design v0.7, section 8.1): the account tools of a booklet campaign and the pack tools.
// scripts/mcp-server.mjs connects it to stdio; tests call handle() directly.
import pkg from '../../package.json' with { type: 'json' };
import { requireValue } from '../core/util.mjs';
import { validateConfig } from '../core/config.mjs';
import { createPrepService } from '../prep/service.mjs';
import { createBookletService } from '../booklet/infrastructure/booklet-service.mjs';
import { createMcpServer } from './protocol.mjs';
import { createCalTools } from './tools.mjs';
import { createPackTools } from './pack-tools.mjs';

// Campaign formats whose accounts the account tools prepare. Other campaigns get the pack tools only.
export const BOOKLET_FORMATS = Object.freeze(['booklet-v1', 'booklet-6p']);

function instructions(accounts) {
  return [
    '고객확보 Loop의 책자 준비 도구다.',
    ...(accounts ? ['next_work가 발급한 처리권이 있는 업체만 처리하고, 결과는 처리권으로만 기록한다. 개선 의견은 propose_improvement로 남긴다.'] : []),
    '팩 도구(list_packs, get_card, validate_profile, preview_booklet, get_run)는 처리권 없이 업종 팩을 조회하고 고객 책자 미리보기를 생성한다.',
    '발송, 발송 한도, 연락 중지 해제, 마스터 콘텐츠 변경, 카드 승인 도구는 없다.',
  ].join(' ');
}

// booklet: the booklet service for the pack tools; by default the one for this data folder.
export async function createCalMcpServer({ db, config, dataDir, env = {}, clock = () => new Date(), prepOptions = {}, booklet, log = () => {} }) {
  validateConfig(config);
  requireValue(config.mode === 'fixture' || (env.CAL_DEPLOYMENT_ROLE === 'mac_mini_production_worker' && config.enabled === true), 'Outside fixture mode the MCP server needs the Mac production role and an enabled campaign', 'WORKER_ROLE_REQUIRED');
  const accounts = BOOKLET_FORMATS.includes(config.releases?.proposal_format);
  const packService = booklet ?? createBookletService({ dataDir, env, clock });
  const tools = [];
  if (accounts) {
    const prep = createPrepService({ db, dataDir, env, clock, sixPage: packService, masterDirectory: config.master?.directory, campaignId: config.campaign_id, mode: config.mode, proposalFormat: config.releases.proposal_format, ...prepOptions });
    const master = await prep.master();
    tools.push(...createCalTools({ db, config, prep, master, clock }));
  }
  tools.push(...createPackTools({ booklet: packService }));
  return createMcpServer({ name: 'client-acquisition-loop', version: pkg.version, instructions: instructions(accounts), tools, log });
}
