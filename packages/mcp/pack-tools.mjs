// Pack tools (booklet MCP plan, phase 3): industry packs, cards and customer booklet previews. They need no claim and no
// database, write only preview runs in the data folder, and change no account, card approval or master content.
import { BookletError } from '../booklet/domain/errors.mjs';

export const PACK_TOOL_NAMES = Object.freeze(['list_packs', 'get_card', 'validate_profile', 'preview_booklet', 'get_run']);

const record = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const read = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
// A preview writes a run folder, and the same input returns the same run.
const preview = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const cardId = { type: 'string', minLength: 1, maxLength: 16, pattern: '^[A-Za-z0-9][A-Za-z0-9_-]*$', description: 'list_packs가 표시하는 카드 ID(예: EB1)' };
const profile = { type: 'object', description: 'get_card의 profile_format을 따르는 고객 정보(cal-booklet-profile/v0.1)' };
const runId = { type: 'string', pattern: '^run-[0-9a-f]{24}$', description: 'preview_booklet이 반환한 실행 ID' };

// Booklet errors carry their details as an object. The tool error lists them, so that the agent can fix each item.
function toolError(error) {
  if (!(error instanceof BookletError)) return error;
  const details = Array.isArray(error.details?.errors) ? error.details.errors : error.details === undefined ? undefined : [error.details];
  return Object.assign(new Error(error.message), { code: error.code, ...(details ? { details } : {}) });
}
const handle = call => async args => {
  try { return await call(args); }
  catch (error) { throw toolError(error); }
};

// booklet: the booklet service (packages/booklet/infrastructure/booklet-service.mjs) or a stand-in with the same methods.
export function createPackTools({ booklet }) {
  return [
    {
      name: 'list_packs', title: '업종 팩 목록', annotations: read,
      description: '업종 팩과 카드 목록(카드 ID, 세그먼트, 관점, 승인 상태, 버전)을 조회한다. 처리권이 필요 없다.',
      inputSchema: record({}),
      handler: handle(() => booklet.listPacks()),
    },
    {
      name: 'get_card', title: '카드 정보 조회', annotations: read,
      description: '카드 1장이 고객 정보에서 읽는 항목(필수 여부, 형식, 함께 필요한 항목, 인용 문장 필요 여부), 업종 팩의 사업장 낱말, 고객 정보 형식(profile_format)을 조회한다. 값이 없는 선택 항목은 카드의 대체 문구로 조립된다.',
      inputSchema: record({ card_id: cardId }),
      handler: handle(args => booklet.getCard(args)),
    },
    {
      name: 'validate_profile', title: '고객 정보 검사', annotations: read,
      description: '고객 정보를 카드 기준으로 검사하고 저장하지 않는다. 근거 사실 ID가 없는 값, 없는 사실 ID, 빠진 필수 항목, 브랜드 색 형식과 역할을 확인하고, 대체 문구로 조립될 항목(fallbacks)과 카드가 사용하지 않는 값(unused)을 표시한다.',
      inputSchema: record({ card_id: cardId, profile }),
      handler: handle(args => booklet.validateProfile(args)),
    },
    {
      name: 'preview_booklet', title: '고객 책자 미리보기', annotations: preview,
      description: '처리권 없이 카드와 고객 정보로 6쪽 책자를 조립하고 렌더링한 뒤 결정적 검사를 실행한다. 결과는 실행 기록으로 저장하고, 같은 입력에는 같은 실행 ID와 저장된 결과를 반환한다. 쪽별 PNG와 PDF는 파일 경로로 제공한다. 업체 상태, 카드 승인, 발송은 변경하지 않는다.',
      inputSchema: record({ card_id: cardId, profile }),
      handler: handle(args => booklet.previewBooklet(args)),
    },
    {
      name: 'get_run', title: '미리보기 실행 기록 조회', annotations: read,
      description: 'preview_booklet의 실행 기록(카드, 고객, 검사 결과, 대체 문구 항목, 파일 경로)을 실행 ID로 조회한다.',
      inputSchema: record({ run_id: runId }),
      handler: handle(args => booklet.getRun(args)),
    },
  ];
}
