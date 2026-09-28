// Fictional read-only responses for capturing the unmodified product UI.
// Contracts: StoreManager web/lib/{onboarding-status,ops-deep,feature-views,approval-queue}.
export const STORE = '11111111-1111-4111-8111-111111111111';
const TENANT = '11111111-1111-1111-1111-111111111111';
const now = '2026-09-28T09:00:00+09:00';
const day = '2026-09-28';
const stores = [{ id: STORE, name: '예시 매장 A', address: null, mapState: 'MATCH_CONFIRMED', onboardingState: 'STORE_ACTIVE', mapPlaceRef: 'fictional-place-a', candidates: [] }];
const data = value => ({ data: value });
const staff = ['직원 A', '직원 B', '직원 C'];
const assignments = staff.flatMap((name, s) => [0,1,2,3,4].map(d => ({ assignment_id: `a-${s}-${d}`, staff_id: `staff-${s}`, staff_name: name, start_at: new Date(Date.UTC(2026, 8, 28 + d, s * 2)).toISOString(), end_at: new Date(Date.UTC(2026, 8, 28 + d, s * 2 + 6)).toISOString(), role: ['오픈', '운영', '마감'][s], break_minutes: 30 })));
const menu = [['아메리카노', 60, 4000, 1200], ['카페라테', 40, 5000, 2000], ['샌드위치', 20, 6500, 3900]].map(([name, units, price, cost], i) => ({ menu_id: `menu-${i}`, name, units_sold: units, sell_price_krw: price, direct_ingredient_cost_per_unit_krw: cost, sales_krw: units * price, direct_ingredient_cost_krw: units * cost, direct_cost_margin_krw: units * (price - cost), direct_cost_margin_rate: (price - cost) / price, zone: 'healthy', cost_basis_kind: 'menu_cost', cost_input_ref: `menu_costs:menu-${i}`, sales_input_refs: [`sales:row-${i}`] }));
const sales = menu.reduce((sum, item) => sum + item.sales_krw, 0);
const costs = menu.reduce((sum, item) => sum + item.direct_ingredient_cost_krw, 0);
const brief = (feature, title, detail, id) => ({ id: `briefing-${id}`, case_id: `00000000-0000-4000-8000-00000000000${id}`, case_version: 1, feature_id: feature, primary_capability_id: feature === 'F03' ? 'PEO-01' : 'EXE-01', confidence: 0.9, confidence_basis: '가상 운영 기록', store: { id: STORE, name: '예시 매장 A' }, severity: 'attention', user_attention: 'decision', state: 'awaiting_approval', title, one_line_impact: detail, agent_work_summary: '기록과 확인 항목을 정리했습니다.', next_user_action: { kind: 'APPROVE', label: '내용 검토', inaction_behavior: '검토 전에는 기존 업무 기준을 유지합니다.', approval_contract: 'A1', required_role: 'owner', risk_tier: 'R1' }, freshness: { source_mode: 'LIVE', observed_at: now, stale_after: '2026-09-29T09:00:00+09:00', is_stale: false, completeness_ratio: 1, missing_fields: [] }, delivery_evidence_level: 'LOCAL_INTEGRATED', data_source_mode: 'LIVE', effect_capability: 'PROPOSAL_ONLY', execution_status: 'not_executed', status_basis: 'APPROVAL', retry_state: 'NONE', evidence_count: 2, approval_id: null, updated_at: now });

export const responses = {
  '/v1/onboarding/status': { workspaceState: 'ONBOARDING_ACTIVE', ddayAt: '2026-10-31T00:00:00+09:00', daysRemaining: 0, billing: { state: 'PAYMENT_ACTIVE', billableStores: 1 }, stores },
  '/v1/stores': { items: stores, data: stores },
  '/v1/manager/briefings/today': { as_of: now, tenant_id: TENANT, store_scope: [STORE], source_freshness: 'fresh', connection_warnings: [], next_refresh_at: '2026-09-28T10:00:00+09:00', decision_items: [brief('F02', '마감 점검 기록 1건 재확인', '담당자가 올린 기록을 확인하고 다음 조치를 정합니다.', 1), brief('F03', '다음 근무표 초안 검토', '가능 시간과 미충족 항목을 확인합니다.', 2)], in_progress_items: [], normal_summary: { store_count: 1, metric_count: 4, auto_closed_count: 0 } },
  '/v1/approvals': { items: [{ id: 'proposal:00000000-0000-4000-8000-000000000001', kind: 'proposal', store_name: '예시 매장 A', target_kind: 'schedule', action_preview: '다음 근무표 초안을 검토합니다. 채택해도 외부 실행은 하지 않습니다.', action_risk_tier: 'R1', preview_hash: 'a'.repeat(64), source: 'product_proposal', required_role: 'owner', created_at: now, preview_ref: null }] },
  '/v1/schedules': data({ external_effect_count: 0, static_prototype: false, current_drafts: [{ id: '00000000-0000-4000-8000-000000000010', cycle_id: '00000000-0000-4000-8000-000000000011', version: 1, assignments, uncovered_slots: [], hard_violations: [], blocking_inputs: [], approval_ready: true }], confirmed_shifts: [], cycles: [{ id: '00000000-0000-4000-8000-000000000011', week_start: day, status: 'planning', current_draft_version: 1, input_deadline: null }] }),
  '/v1/operations/daily-status': data({ business_date: day, tasks: ['오픈 준비 확인', '작업대 정리', '마감 점검'].map((title, i) => ({ id: `task-${i}`, title, status: i < 2 ? 'completed' : 'assigned', assignee_id: `staff-${i}`, assignment_origin: 'manual', assignment_basis: null })), manual_checks: [{ id: 'check-1', manual_id: '작업대 정리', status: 'PASS', submitted_by: 'staff-0', available_judgments: [] }, { id: 'check-2', manual_id: '마감 점검', status: 'received', submitted_by: 'staff-1', available_judgments: ['PASS', 'FAIL', 'INVALID'] }], owner_exceptions: [], normal_summary: { completed_tasks: 2, on_time_attendance: 3, auto_assigned_tasks: 0 } }),
  '/v1/control/assignable-members': { status: 'ok', items: staff.map((name, i) => ({ assignee_id: `staff-${i}`, name, role: 'staff', is_self: false })) },
  '/v1/finance/margins': data({ metric_label: '상품 직접 원재료비 기준 마진', excluded_costs: ['labor', 'rent', 'utilities'], calculation_status: 'complete', missing_fields: [], totals_scope: 'all_lines', total_sales_krw: sales, total_direct_ingredient_cost_krw: costs, total_direct_cost_margin_krw: sales - costs, direct_cost_margin_rate: (sales - costs) / sales, input_quality_score: 1, accuracy_warnings: [], lines: menu, peer_baseline: null }),
  '/v1/finance/margin-trend': data({ points: [] }),
  '/v1/inventory/status': { effect_capability: 'PROPOSAL_ONLY', snapshot: { observed_at: now }, items: [{ sku: '종이컵', unit: '개', quantity: 120, status: 'proposal_ready', recommended_quantity: 200, expected_cost_krw: 18000, depletion_on: '2026-10-01', reorder_on: '2026-09-29', policy_version: 1, warnings: [] }, { sku: '우유', unit: '팩', quantity: 14, status: 'sufficient', policy_version: 1, warnings: [] }] },
  '/v1/customer-cases': { items: [{ caseId: '00000000-0000-4000-8000-000000000021', caseType: 'inquiry', state: 'draft_ready', openedAt: now }, { caseId: '00000000-0000-4000-8000-000000000022', caseType: 'complaint', state: 'received', openedAt: now }] },
  '/v1/incidents': { items: [{ incidentId: '00000000-0000-4000-8000-000000000031', incidentType: 'equipment', state: 'received', startedAt: now }, { incidentId: '00000000-0000-4000-8000-000000000032', incidentType: 'facility', state: 'in_progress', startedAt: now }] },
  '/v1/growth/campaign-opportunities': data({ id: '00000000-0000-4000-8000-000000000041', outcome: 'recommend_campaign', candidate_window: 'afternoon', causal_claim_allowed: false, demand_gap_units: 12, excluded_counts_by_reason: {}, limitations: ['가상 데이터로 준비한 발송안 검토 예시입니다. 외부 발송은 하지 않습니다.'] }),
  '/v1/grants/matches': data({ items: [{ opportunity_id: '00000000-0000-4000-8000-000000000051', title: '[가상 공고] 운영 환경 개선 지원', eligibility_status: 'needs_review', draft_allowed: false, draft_block_reasons: ['missing_profile_facts'], source_url: null, deadline: null }], missing_profile_facts: [], preparation_boundary: '자료 준비만 지원하며 신청은 운영자가 직접 합니다.', excluded_expired_count: 0 }),
  '/v1/staff-tasks': { items: [] },
  '/v1/invitations': { items: [] },
  '/v1/control/members': { items: [] },
  '/v1/control/memberships': { items: [] },
  '/v1/operations/standards/head': { status: 'empty', head: null },
  '/v1/attendance': { status: 'ok', items: [0,1,2].map(i => ({ id: `00000000-0000-4000-8000-00000000006${i}`, staff_id: `staff-${i}`, staff_name: staff[i], work_date: day, status: 'on_time', late_minutes: 0, early_minutes: 0, worked_hours: 5.5, planned_hours: 5.5, early_leave_reason: null })) },
  '/v1/attendance/exceptions': data({ exceptions: [], normal_hidden_count: 3, normal_records_folded: true, employee_fault_inference: false }),
  '/v1/governance/offboarding': { items: [] },
  '/v1/me/entitlements': { items: [] },
};
responses['/v1/operations/assignable-members'] = responses['/v1/control/assignable-members'];
responses['/v1/finance/margins'].data.totals_scope = 'all_priced_sales';
responses['/v1/customer-cases'].items[1].caseType = 'inquiry';
responses['/v1/customer-cases'].items[1].state = 'facts_requested';
for (const item of responses['/v1/incidents'].items) item.incidentType = 'facility_issue_reported';
responses['/v1/incidents'].items[0].state = 'reported';
responses['/v1/incidents'].items[1].state = 'active';
responses['/v1/inventory/status'].items = responses['/v1/inventory/status'].items.slice(0,1);
responses['/v1/growth/campaign-opportunities'].data.candidate_window = '14:00-17:00 Asia/Seoul';
responses['/v1/growth/campaign-opportunities'].data.limitations = ['preview_only_no_external_dispatch'];
responses['/v1/grants/matches'].data.preparation_boundary = 'draft_only_no_external_submission';
responses['/v1/grants/matches'].data.items[0].eligibility_status = 'unknown';
responses['/v1/grants/matches'].data.items[0].draft_block_reasons = ['eligibility_unknown'];

export function captureResponse(url) {
  return responses[new URL(url, 'http://127.0.0.1').pathname];
}
