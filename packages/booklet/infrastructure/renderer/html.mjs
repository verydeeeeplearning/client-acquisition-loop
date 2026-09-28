import { BookletError } from '../../domain/errors.mjs';
import { brandTheme, HEX_COLOR } from '../../domain/brand.mjs';

// HTML for the 6-page booklet (1080×1440 per page). This is a port of the industry-common prototype renderer
// (runtime/pipeline-test-v0.7/eb1/scripts/render-6p.mjs); intentional shared readability changes are
// recorded in fixtures/booklet/README.md and covered by the render fixtures.
export const PAGE_WIDTH = 1080;
export const PAGE_HEIGHT = 1440;
export const FOOTER_TOP = 1364;
const W = PAGE_WIDTH;
const H = PAGE_HEIGHT;
// Site noun and tab names (common decision 3). IRs without terms use the cafe values.
const DEFAULT_TERMS = { site: '매장', tabs: ['오늘', '운영', '매장', '설정'] };

const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Compound words joined by a middle dot ('점주·점장') wrap as one unit.
const h = value => esc(value).replace(/[가-힣A-Za-z0-9]+(?:·[가-힣A-Za-z0-9]+)+/g, w => `<span class="nw">${w}</span>`);
const emph = (line, e) => (e && line.includes(e) ? h(line).replace(h(e), `<em>${h(e)}</em>`) : h(line));

// The paired photo is the scene that has '<name>_crops' crop boxes (cafe b3_compare, education photos).
export const pairedScene = scenes => Object.keys(scenes ?? {}).find(k => scenes[`${k}_crops`]);

// Line icons drawn with the same stroke as the Feather set (MIT).
const ICONS = {
  photo_call: '<rect x="2" y="3" width="15" height="13" rx="2"/><circle cx="7" cy="7.5" r="1.4"/><polyline points="17 12 12.5 8 3 16"/><path d="M22 18.6v1.9a1.3 1.3 0 0 1-1.4 1.3 12.6 12.6 0 0 1-5.5-2 12.4 12.4 0 0 1-3.8-3.8 12.6 12.6 0 0 1-2-5.5A1.3 1.3 0 0 1 10.6 9" transform="translate(0 0)"/>',
  customer: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z"/><line x1="12" y1="7.5" x2="12" y2="12"/><line x1="12" y1="15" x2="12" y2="15.2"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><circle cx="7.5" cy="14" r="1"/><circle cx="12.5" cy="18" r="1"/><circle cx="17" cy="15" r="1"/>',
  calendar_check: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><polyline points="9 16 11 18 15.5 13.5"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.1-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7 12.8 12.8 0 0 0 .7 2.8 2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5 12.8 12.8 0 0 0 2.8.7 2 2 0 0 1 1.7 2z"/>',
  search: '<circle cx="11" cy="11" r="7.5"/><line x1="21" y1="21" x2="16.4" y2="16.4"/>',
  mail: '<path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><polyline points="22 6 12 13 2 6"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  hq: '<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/><path d="M16 9h2a2 2 0 0 1 2 2v10"/><line x1="2.5" y1="21" x2="21.5" y2="21"/><line x1="8" y1="7.5" x2="12" y2="7.5"/><line x1="8" y1="11.5" x2="12" y2="11.5"/><line x1="8" y1="15.5" x2="12" y2="15.5"/>',
  store: '<path d="M3 9l1.6-5h14.8L21 9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 11.5V21h14v-9.5"/><path d="M10 21v-5h4v5"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  chevron_left: '<polyline points="15 18 9 12 15 6"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><rect x="9" y="2.5" width="6" height="3" rx="1"/><line x1="8.5" y1="10.5" x2="15.5" y2="10.5"/><line x1="8.5" y1="14.5" x2="13.5" y2="14.5"/>',
  compass: '<circle cx="12" cy="12" r="9.5"/><polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5"/>',
  clock: '<circle cx="12" cy="12" r="9.5"/><polyline points="12 6.5 12 12 15.5 14"/>',
  sliders: '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="9" cy="7" r="2.2" fill="#fff"/><circle cx="15" cy="17" r="2.2" fill="#fff"/>',
};
export const ICON_NAMES = Object.freeze(Object.keys(ICONS));
function icon(name, size, color = '#374151', stroke = 2) {
  if (!Object.hasOwn(ICONS, name)) throw new BookletError('RENDER_ICON_UNKNOWN', `Unknown icon '${name}'`, { icon: name, known: ICON_NAMES });
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

const css = font => `
@font-face{font-family:'Pretendard';src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:45 920;font-style:normal;font-display:block}
@page{size:${W}px ${H}px;margin:0}
:root{--brand:#D97757;--brand-dark:#C15F3C;--brand-bg:#FBEFE9;--ink:#1a1d21;--sub:#6b7280;--line:#e5e7eb;
--user-fg:#1d4ed8;--user-bg:#dbeafe;--sys-fg:#374151;--sys-bg:#f3f4f6;--wait-fg:#b45309;--wait-bg:#fef3c7;--done-fg:#15803d;--done-bg:#dcfce7}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#fff}
body{font-family:'Pretendard',sans-serif;color:var(--ink);-webkit-font-smoothing:antialiased;word-break:keep-all;overflow-wrap:break-word;font-variant-numeric:tabular-nums}
.page{position:relative;width:${W}px;height:${H}px;overflow:hidden;break-after:page;background:#fff}
.nw{white-space:nowrap}
.top{position:absolute;left:72px;right:72px;top:40px;height:44px;display:flex;justify-content:space-between;align-items:center}
.top .wm{font-size:26px;font-weight:800;color:var(--brand-dark);letter-spacing:-.01em}
.top .ctx{font-size:22px;font-weight:600;color:var(--sub)}
.foot{position:absolute;left:72px;right:72px;top:${FOOTER_TOP + 8}px;padding-top:12px;border-top:1px solid var(--line);display:flex;justify-content:space-between;font-size:20px;color:var(--sub)}
.hl{position:absolute;left:72px;width:936px;top:116px;font-size:56px;line-height:1.3;font-weight:800;letter-spacing:-.025em}
.hl .ln{display:block;white-space:nowrap}
.hl em{font-style:normal;color:var(--brand-dark)}
.lead{position:absolute;left:72px;width:936px;font-size:28px;line-height:1.45;color:#374151}
.label{position:absolute;z-index:6;display:inline-flex;align-items:center;padding:7px 16px;border-radius:999px;background:rgba(255,255,255,.95);border:1px solid var(--line);font-size:26px;font-weight:600;color:#374151;box-shadow:0 2px 10px rgba(0,0,0,.10);white-space:nowrap}
.scene{position:absolute;left:72px;width:936px;border-radius:28px;overflow:hidden;box-shadow:0 10px 30px rgba(26,29,33,.12)}
.scene img{display:block;width:100%;height:100%;object-fit:cover}
.cols{position:absolute;left:72px;width:936px;display:grid;grid-template-columns:repeat(3,1fr);gap:24px}
.col{display:flex;flex-direction:column;align-items:center;text-align:center;gap:16px}
.col .bubble{width:92px;height:92px;border-radius:50%;background:var(--sys-bg);display:flex;align-items:center;justify-content:center}
.col .num{width:56px;height:56px;border-radius:50%;background:var(--ink);color:#fff;font-size:28px;font-weight:800;display:flex;align-items:center;justify-content:center}
.col p{font-size:28px;line-height:1.38;font-weight:600;color:var(--ink)}
.cols-title{position:absolute;left:72px;width:936px;font-size:26px;font-weight:700;color:var(--sub)}
/* 휴대폰 */
.phone{position:absolute;width:360px;height:740px;background:#16181b;border-radius:56px;padding:12px;box-shadow:0 34px 60px rgba(26,29,33,.30),0 8px 18px rgba(26,29,33,.18);transform-origin:top left;z-index:4}
.phone .island{position:absolute;top:24px;left:50%;transform:translateX(-50%);width:98px;height:28px;border-radius:14px;background:#16181b;z-index:3}
.screen{position:relative;width:100%;height:100%;background:#f7f7f8;border-radius:44px;overflow:hidden;font-size:15px;color:var(--ink);display:flex;flex-direction:column}
.sb{flex:none;height:54px;display:flex;justify-content:space-between;align-items:flex-end;padding:0 30px 8px;font-size:15px;font-weight:700}
.sb i{font-style:normal;letter-spacing:2px;font-size:11px}
.body{flex:1;padding:6px 16px 0;display:flex;flex-direction:column;gap:12px;overflow:hidden}
.tabbar{flex:none;height:74px;background:#fff;border-top:1px solid var(--line);display:grid;grid-template-columns:repeat(4,1fr);padding:10px 6px 18px}
.tabbar div{display:flex;flex-direction:column;align-items:center;gap:4px;font-size:11px;color:#9ca3af;font-weight:600}
.tabbar .on{color:var(--brand)}
.app-title{font-size:30px;font-weight:800;letter-spacing:-.02em;padding:4px 2px 0}
.chip{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:10px;font-size:12.5px;font-weight:700;white-space:nowrap}
.chip.org{background:#fff;border:1px solid var(--line);color:#374151;align-self:flex-start}
.chip.sys{background:var(--sys-bg);color:var(--sys-fg)}
.chip.wait{background:var(--wait-bg);color:var(--wait-fg)}
.chip.done{background:var(--done-bg);color:var(--done-fg)}
.chip.user{background:var(--user-bg);color:var(--user-fg)}
.card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:14px}
.card-h{display:flex;flex-direction:column;gap:3px;margin-bottom:12px}
.card-h b{font-size:17px}
.muted{color:var(--sub);font-size:12.5px;font-weight:500}
.grid62{display:grid;grid-template-columns:repeat(8,26px);gap:6px;justify-content:center}
.grid62 span{width:26px;height:26px;border-radius:7px;background:var(--done-bg);border:1px solid #bbf7d0}
.grid62 span.w{background:var(--wait-bg);border:2px solid #f59e0b}
.legend{display:flex;justify-content:center;gap:16px;margin-top:12px;font-size:13px;font-weight:600;color:#374151}
.legend b{font-size:15px}
.dot{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:0}
.dot.done{background:#86efac}.dot.wait{background:#f59e0b}
.row{display:flex;justify-content:space-between;align-items:center;padding:10px 2px;border-top:1px solid #f0f1f3;font-size:14px;font-weight:700}
.row:first-of-type{border-top:0}
.appbar{display:flex;align-items:center;gap:6px;font-size:18px;font-weight:800;padding:2px 0}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.stat{background:#fff;border:1px solid var(--line);border-radius:14px;padding:10px 10px 12px}
.stat .k{font-size:12px;color:var(--sub);font-weight:600}
.stat .v{font-size:23px;font-weight:800;margin-top:4px}
.stat.wait{background:var(--wait-bg);border-color:#fcd34d}
.stat.wait .k,.stat.wait .v{color:var(--wait-fg)}
.stat .v.done{color:var(--done-fg)}
.btn{display:flex;align-items:center;justify-content:center;height:48px;border-radius:14px;font-size:16px;font-weight:800}
.btn.primary{background:var(--brand);color:#fff}
.btn.ghost{background:#fff;border:1px solid var(--line);color:#374151}
.marker{position:absolute;z-index:7;width:42px;height:42px;border-radius:50%;background:var(--ink);color:#fff;font-size:24px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 4px #fff}
/* 4쪽 흐름 */
.flow{position:absolute;left:72px;width:936px}
.step{position:absolute;left:0;width:936px;display:grid;grid-template-columns:300px 1fr;gap:36px;align-items:center}
.actor{display:flex;flex-direction:column;gap:10px}
.actor .who{display:flex;align-items:center;gap:14px}
.actor .num{width:52px;height:52px;border-radius:50%;background:var(--ink);color:#fff;font-size:26px;font-weight:800;display:flex;align-items:center;justify-content:center;flex:none}
.actor .ava{width:72px;height:72px;border-radius:50%;background:var(--sys-bg);display:flex;align-items:center;justify-content:center;overflow:hidden;flex:none}
.actor .ava img{width:100%;height:100%;object-fit:cover;transform:scale(1.12)}
.actor .name{font-size:32px;font-weight:800}
.actor p{font-size:27px;line-height:1.38;color:#374151;font-weight:600}
.mock{background:#fff;border:1px solid var(--line);border-radius:22px;padding:22px 26px;box-shadow:0 12px 28px rgba(26,29,33,.10);display:flex;flex-direction:column;gap:12px}
.mock .t{font-size:18px;color:var(--sub);font-weight:700;display:flex;justify-content:space-between}
.mock .m{font-size:25px;font-weight:800;letter-spacing:-.01em}
.mock .chip{font-size:17px;padding:6px 12px;border-radius:10px}
.mock .s{font-size:18px;color:var(--sub);font-weight:600}
.mock .btns{display:grid;grid-template-columns:1fr 1.4fr;gap:12px}
.mock .btn{height:54px;font-size:19px}
.rail{position:absolute;left:25px;width:3px;background:repeating-linear-gradient(to bottom,#d1d5db 0 8px,transparent 8px 16px)}
/* 5쪽 대화 */
.chat{position:absolute;left:72px;width:936px;background:var(--sys-bg);border-radius:32px;padding:40px 36px;display:flex;flex-direction:column;gap:34px}
.qa{display:flex;flex-direction:column;gap:16px}
.q{align-self:flex-end;max-width:640px;background:#374151;color:#fff;border-radius:26px 26px 6px 26px;padding:18px 26px;font-size:28px;font-weight:700;line-height:1.4}
.a{display:flex;gap:16px;align-items:flex-start}
.a .ava{width:64px;height:64px;border-radius:18px;overflow:hidden;flex:none}
.a .ava img{width:100%;height:100%;object-fit:cover}
.a p{background:#fff;border:1px solid var(--line);border-radius:6px 26px 26px 26px;padding:18px 26px;font-size:28px;line-height:1.45;max-width:760px}
/* 6쪽 */
.bar{position:absolute;left:72px;width:936px;height:88px;display:flex;border-radius:22px;overflow:hidden}
.bar div{display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:800}
.conds{position:absolute;left:72px;width:936px;display:flex;gap:14px;flex-wrap:wrap}
.cond{display:inline-flex;align-items:center;gap:10px;padding:12px 22px;border-radius:999px;background:var(--sys-bg);font-size:26px;font-weight:700;white-space:nowrap}
.cta{position:absolute;left:72px;width:936px;background:var(--brand);border-radius:32px;padding:40px 44px;display:flex;justify-content:space-between;align-items:center;color:#fff}
.cta .t{display:flex;flex-direction:column;gap:18px}
.cta .t b{font-size:40px;line-height:1.3;font-weight:800;letter-spacing:-.02em}
.qr{width:196px;display:flex;flex-direction:column;align-items:center;gap:10px}
.qr .box{width:196px;height:196px;border-radius:18px;background:#fff;color:var(--sub);display:flex;align-items:center;justify-content:center;text-align:center;font-size:18px;font-weight:600;padding:16px}
.qr span{font-size:22px;font-weight:700}
.linkrow{position:absolute;left:72px;width:936px;font-size:26px;display:flex;gap:14px;align-items:center}
.linkrow b{font-weight:800}
.linkrow span{color:var(--sub)}
.signoff{position:absolute;left:72px;display:flex;align-items:center;gap:18px}
.signoff img{width:76px;height:76px;border-radius:20px}
.signoff b{font-size:34px;font-weight:800;color:var(--brand-dark)}
.signoff span{display:block;font-size:18px;letter-spacing:.18em;color:var(--sub);font-weight:700;margin-top:2px}
/* 1쪽 */
.lockup{position:absolute;left:72px;top:76px;display:flex;align-items:center;gap:24px}
.lockup img{width:112px;height:112px;border-radius:28px;box-shadow:0 8px 22px rgba(193,95,60,.25)}
.lockup b{display:block;font-size:48px;font-weight:800;color:var(--brand-dark);letter-spacing:-.02em}
.lockup span{display:block;font-size:20px;letter-spacing:.2em;color:var(--sub);font-weight:700;margin-top:4px}
.halo{position:absolute;border-radius:50%;background:var(--brand-bg)}
.hint{position:absolute;left:72px;width:936px;display:flex;justify-content:center;align-items:center;gap:12px;font-size:26px;font-weight:600;color:#374151}
.guide{position:absolute;left:72px;width:936px;display:flex;align-items:center;gap:20px}
.guide .ava{width:84px;height:84px;border-radius:50%;overflow:hidden;flex:none;box-shadow:0 4px 12px rgba(0,0,0,.12)}
.guide .ava img{width:100%;height:100%;object-fit:cover;transform:scale(1.15)}
.guide .who{font-size:21px;font-weight:700;color:var(--sub)}
.guide p{font-size:28px;line-height:1.4;font-weight:600}
/* 2회차 추가: 비교 사진, 진행 막대, 5쪽 공존 그림, 균형 줄 바꿈 */
.thumb{border-radius:14px;background-color:#e5e7eb;background-repeat:no-repeat;flex:none;border:1px solid var(--line)}
.cmp{display:flex;gap:20px}
.cmp figure{display:flex;flex-direction:column;gap:10px}
.cmp figcaption{font-size:17px;font-weight:700;color:#374151;display:flex;gap:8px;align-items:center;white-space:nowrap}
.pbar{height:10px;border-radius:6px;background:#e5e7eb;margin:10px 0 4px;overflow:hidden}
.pbar i{display:block;height:100%;background:#86efac}
.coexist{position:absolute;left:72px;width:936px;display:flex;align-items:center;gap:16px}
.tile{flex:1;display:flex;align-items:center;gap:18px;background:#fff;border:1px solid var(--line);border-radius:24px;padding:24px;box-shadow:0 6px 18px rgba(26,29,33,.07)}
.tile-ic{width:88px;height:88px;border-radius:22px;background:var(--sys-bg);display:flex;align-items:center;justify-content:center;overflow:hidden;flex:none}
.tile-ic img{width:100%;height:100%;object-fit:cover}
.tile b{display:block;font-size:30px;font-weight:800}
.tile span{display:block;font-size:26px;color:#374151;font-weight:600;margin-top:6px;line-height:1.35;text-wrap:balance}
.plus{font-size:44px;font-weight:800;color:#9ca3af}
.actor p{padding-left:66px}
.col p,.actor p,.a p,.q,.guide p,.lead{text-wrap:balance}
/* 3회차: 4쪽 단계는 위쪽 정렬로 번호 원을 잇고, 5쪽 두 상자는 높이를 맞춘다. */
.step{align-items:start}
.coexist{align-items:stretch}
.plus{align-self:center}
.chat{gap:44px;padding:48px 40px}
.cta .t b{max-width:560px;text-wrap:balance}
/* 4회차: 파이소 배경에 상태 색(시스템 처리 회색)을 쓰지 않는다(설계 브리프 사용 규칙 4). 본문 최소 글자는 24px로 맞춘다. */
.ava.mascot,.tile-ic.mascot{background:#fff;border:1px solid var(--line)}
.guide .who{font-size:26px;color:#374151}
.qr span{font-size:24px}
/* 6회차(고객 관점 반영): 1쪽 확인 필요 칸 강조, 2쪽 대화방 화면, 2쪽과 3쪽의 같은 배치, 4쪽 기준 배포 문장 */
.grid62{grid-template-columns:repeat(8,22px);gap:5px}
.grid62 span{width:22px;height:22px}
.grid62 span.w{background:#b45309;border:0}
.dot.wait{background:#b45309}
/* 7회차(컨셉 관점 반영): 1쪽 확인 필요 칸은 설계 브리프의 대기 토큰(#b45309)을 쓴다. 4쪽 승인 화면에 매장별 사유, 5쪽에 '자주 받는 질문' 표시 */
.mock .srow{display:flex;justify-content:space-between;align-items:center;font-size:18px;font-weight:700;padding:6px 0;border-top:1px solid #f0f1f3}
.mock .srow:first-child{border-top:0}
.qa-title{font-size:26px;font-weight:800;color:var(--sub);margin-bottom:-14px}
.lockup .desc{letter-spacing:0;font-size:26px;color:#374151;font-weight:600;margin-top:6px}
.hint{font-size:30px}
.chat-top{display:flex;align-items:center;gap:6px;font-size:17px;font-weight:800;padding:4px 16px 8px;background:#fff;border-bottom:1px solid var(--line)}
.notice{margin:10px 12px 0;background:#fff;border:1px solid var(--line);border-radius:12px;padding:9px 11px;font-size:12.5px;line-height:1.45;color:#374151;display:flex;gap:6px}
.msgs{flex:1;display:flex;flex-direction:column;gap:9px;padding:10px 12px;overflow:hidden}
.msg{display:flex;gap:8px;align-items:flex-start}
.msg .av{width:30px;height:30px;border-radius:50%;background:#d1d5db;color:#374151;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;flex:none}
.msg .who{font-size:11.5px;color:var(--sub);font-weight:700;margin-bottom:3px}
.msg .bub{background:#fff;border-radius:4px 12px 12px 12px;padding:7px 10px;font-size:13px}
.msg .thumb{border-radius:10px}
.chatbg{background:#e9ecef}
.ctx-line{position:absolute;left:72px;width:936px;display:flex;align-items:center;gap:14px;background:#f7f7f8;border:1px solid var(--line);border-radius:18px;padding:16px 22px;font-size:27px;font-weight:600;color:var(--ink)}
.actor .sub{display:block;font-size:24px;font-weight:600;color:var(--sub);margin-top:-4px}
/* 9회차(재확인 반영): 1쪽 확인 필요 셀은 대기 배경과 대기 테두리로 표시해, 같은 쪽의 주황과 붙어 보이지 않게 한다(설계 브리프 1장).
   4쪽 승인 화면의 행은 매장, 사유(근거), 연락 내용을 함께 표시한다. */
.grid62 span.w{background:#fef3c7;border:3px solid #b45309}
.dot.wait{background:#fef3c7;border:2px solid #b45309}
.mock .srow.act3{display:grid;grid-template-columns:132px auto 1fr;gap:10px}
.mock .srow .act{justify-self:end;font-size:18px;font-weight:800;color:var(--ink);white-space:nowrap}
/* 10회차(사용자 결정 7): 5쪽 답변 표시는 답변 말풍선과 같은 흰 바탕의 'A' 글자로 쓴다. */
.a .ava.mark{display:flex;align-items:center;justify-content:center;background:#fff;border:1px solid var(--line);font-size:28px;font-weight:800;color:var(--ink)}
/* 업종 공통 버전: 1쪽 격자 칸 크기(사업장 수에 따라 변경), 4쪽 체크리스트 할 일 화면 */
.grid62 span{width:var(--cell,22px);height:var(--cell,22px)}
.mock .checks{display:grid;grid-template-columns:1fr 1fr;gap:8px 16px}
.mock .ck{display:flex;align-items:center;gap:10px;font-size:18px;font-weight:700;color:#374151}
.mock .ck i{width:26px;height:26px;border-radius:8px;background:var(--done-bg);display:flex;align-items:center;justify-content:center;flex:none}
`;

// Customer brand layer CSS: only the header context, the page-1 client tag and halo, headline emphasis, icon circles and footer rule.
// Elements inside the phone screen (.phone) and the status colors keep the product design (design brief section 1).
// The color tokens are written into the style block as they are, so each one must be #RRGGBB; a caller may pass its own theme.
const CSS_TOKENS = ['client', 'client2', 'ink', 'bg'];
function brandCss(t) {
  for (const token of CSS_TOKENS) {
    if (typeof t[token] !== 'string' || !HEX_COLOR.test(t[token])) {
      throw new BookletError('RENDER_THEME_INVALID', `Theme token '${token}' must be #RRGGBB: ${JSON.stringify(t[token])}`, { token, value: t[token] });
    }
  }
  return `
/* 고객 브랜드 층(2026-09-27 사용자 지시) */
:root{--client:${t.client};--client-2:${t.client2};--client-ink:${t.ink};--client-bg:${t.bg}}
.swatch{display:inline-block;width:14px;height:14px;border-radius:4px;background:linear-gradient(135deg,var(--client) 0 58%,var(--client-2) 58% 100%);flex:none}
.top .ctx{display:flex;align-items:center;gap:10px;color:var(--client-ink);font-weight:700}
.client-tag{position:absolute;right:72px;top:116px;display:flex;align-items:center;gap:12px;font-size:24px;font-weight:700;color:var(--client-ink)}
.client-tag .swatch{width:18px;height:18px;border-radius:5px}
${t.mode === 'text' ? '.hl em{color:var(--client-ink)}' : t.mode === 'tint' ? '.hl em{color:var(--client-ink);background:var(--client-bg)}' : '.hl em{color:var(--ink);background:linear-gradient(transparent 66%,var(--client) 66%,var(--client) 90%,transparent 90%)}'}
.halo{background:var(--client-bg)}
.col .bubble{background:var(--client-bg)}
.foot{border-top:2px solid var(--client)}
.foot::before{content:'';position:absolute;left:0;top:-2px;width:120px;height:2px;background:var(--client-2)}
`;
}

const chrome = ctx => `
  <div class="top" data-layer="chrome"><span class="wm">${h(ctx.ir.chrome.wordmark)}</span><span class="ctx">${ctx.swatch}${h(ctx.ir.chrome.context)}</span></div>`;
const foot = (ctx, n, left = ctx.ir.chrome.footer) => `
  <div class="foot" data-layer="chrome"><span>${h(left)}</span><span>${n} / ${ctx.ir.pages.length}</span></div>`;
const headline = (p, top = 116, size = 56) =>
  `<h1 class="hl" data-layer="copy" style="top:${top}px;font-size:${size}px">${p.headline.map(l => `<span class="ln">${emph(l, p.emphasis)}</span>`).join('')}</h1>`;
// Tab names come from terms.tabs (education '분원', fitness '센터'); icons follow the tab order.
const TAB_ICONS = ['clipboard', 'compass', 'store', 'sliders'];
const tabbar = (ctx, active) => `<div class="tabbar">${ctx.terms.tabs
  .map((t, i) => `<div class="${t === active ? 'on' : ''}">${icon(TAB_ICONS[i], 22, t === active ? '#D97757' : '#9ca3af', 2)}<span>${h(t)}</span></div>`).join('')}</div>`;
// layer: product screens are 'screen'; another app shown inside an example scene (the page-2 chat room) is 'scene', because the label rules differ.
const phone = (inner, { left, top, scale = 1, id = '', layer = 'screen' }) =>
  `<div class="phone visual" ${id ? `id="${id}"` : ''} style="left:${left}px;top:${top}px;transform:scale(${scale})"><div class="island"></div><div class="screen" data-layer="${layer}"><div class="sb"><span>9:41</span><i>▮▮▮ ◉ ▭</i></div>${inner}</div></div>`;

// Site grid: up to 64 sites use 8 columns of 22px cells; more sites widen the grid so that it fits in 9 rows (card inner width 276px).
function gridStyle(total) {
  if (total <= 64) return '';
  const cols = Math.ceil(total / 9);
  const gap = 4;
  const cell = Math.min(18, Math.floor((276 - (cols - 1) * gap) / cols));
  return ` style="grid-template-columns:repeat(${cols},${cell}px);gap:${gap}px;--cell:${cell}px"`;
}

function screenOverview(ctx, s) {
  const cells = Array.from({ length: s.total }, (_, i) => `<span class="${s.pending_cells.includes(i + 1) ? 'w' : ''}"></span>`).join('');
  const done = s.total - s.pending_cells.length;
  return `<div class="body">
    <div class="app-title">${h(s.app_title)}</div>
    <span class="chip org">${icon('hq', 14, '#374151', 2.2)}${h(s.org)}</span>
    <div class="card"><div class="card-h"><b>${h(s.card_title)}</b><span class="muted">${h(s.standard)}</span></div>
      <div class="grid62"${gridStyle(s.total)}>${cells}</div>
      <div class="legend"><span><span class="dot done"></span>${h(s.done_label)} <b>${done}</b></span><span><span class="dot wait"></span>${h(s.pending_label)} <b>${s.pending_cells.length}</b></span></div>
    </div>
    <div class="card" style="padding:4px 14px">
      ${s.rows.map(r => `<div class="row"><span>${h(r.store)}</span><span class="chip wait">${h(r.reason)}</span></div>`).join('')}
    </div>
  </div>${tabbar(ctx, ctx.terms.tabs[0])}`;
}

// Page-2 fictional chat room: no messenger colors or logos. Photos are the left or right half of the paired photo.
function screenChat(ctx, c) {
  return `<div class="chat-top">${icon('chevron_left', 20, '#1a1d21', 2.4)}${h(c.title)}</div>
  <div class="chatbg" style="flex:1;display:flex;flex-direction:column;overflow:hidden">
    <div class="notice">${icon('customer', 16, '#6b7280', 2)}<span>${h(c.notice)}</span></div>
    <div class="msgs">${c.messages.map(m => `<div class="msg"><div class="av">${h(m.from[0])}</div><div><div class="who">${h(m.from)}</div>${m.photo ? half(ctx, m.photo, 108) : `<div class="bub">${h(m.text)}</div>`}</div></div>`).join('')}</div>
  </div>`;
}

function screenStatus(ctx, s) {
  const pct = Math.round((s.progress.done / s.progress.total) * 100);
  return `<div class="body" style="gap:12px">
    <div class="appbar">${icon('chevron_left', 22, '#1a1d21', 2.4)}${h(s.title)}</div>
    <span class="muted" style="margin-top:-6px">${h(s.standard)}</span>
    <div class="stats" data-target="stats">${s.stats.map(st => `<div class="stat ${st.tone === 'wait' ? 'wait' : ''}"><div class="k">${h(st.label)}</div><div class="v ${st.tone === 'done' || st.label === '적용 확인' ? 'done' : ''}">${h(st.value)}</div></div>`).join('')}</div>
    <div class="card" data-target="list" style="padding:10px 14px 4px"><b style="font-size:15px">${h(s.list_title)}</b>
      ${s.rows.map(r => `<div class="row"><span>${h(r.store)}</span><span class="chip wait">${h(r.reason)}</span></div>`).join('')}
    </div>
    <div class="card" data-target="progress" style="padding:12px 14px"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:15px">${h(s.progress.label)}</b><span class="chip sys">${h(s.progress.due)}</span></div>
      <div class="pbar"><i style="width:${pct}%"></i></div><div class="muted" style="text-align:right">${s.progress.done}/${s.progress.total}</div></div>
    <div class="btn primary">${h(s.action)}</div>
  </div>${tabbar(ctx, ctx.terms.tabs[0])}`;
}

// The paired photo holds 2 photos. The crop box (source coordinates) scales one photo to the thumbnail height and centers it.
function half(ctx, side, size) {
  const crops = ctx.pair ? ctx.ir.assets.scenes[`${ctx.pair}_crops`] : null;
  if (!crops || !Array.isArray(crops[side]) || !Array.isArray(crops.size)) {
    throw new BookletError('RENDER_PAIR_MISSING', 'A photo thumbnail needs a paired photo with crop boxes (assets.scenes.<name>_crops)', { side });
  }
  const src = ctx.image(ctx.pair);
  const [x0, y0, x1, y1] = crops[side];
  const k = size / (y1 - y0);
  const pos = `${Math.round(size / 2 - ((x0 + x1) / 2) * k)}px ${Math.round(size / 2 - ((y0 + y1) / 2) * k)}px`;
  return `<div class="thumb" style="width:${size}px;height:${size}px;background-image:url(${src});background-size:${Math.round(crops.size[0] * k)}px ${Math.round(crops.size[1] * k)}px;background-position:${pos}"></div>`;
}

function mock(ctx, s) {
  if (s.kind === 'compare') return `<div class="mock visual" data-layer="screen"><div class="t"><span>${h(s.title)}</span><span>${h(s.time)}</span></div>
      <div class="m">${h(s.headline)}</div>
      <div class="cmp"><figure>${half(ctx, 'left', 128)}<figcaption>${h(s.left_label)}</figcaption></figure>
        <figure>${half(ctx, 'right', 128)}<figcaption>${h(s.right_label)} <span class="chip wait">${h(s.badge)}</span></figcaption></figure></div></div>`;
  if (s.kind === 'approval') return `<div class="mock visual" data-layer="screen"><div class="t"><span>${h(s.sub)}</span><span class="chip user">${h(s.badge)}</span></div>
      <div class="m">${h(s.title)}</div><div>${s.stores.map(x => x.action
        ? `<div class="srow act3"><span>${h(x.store)}</span><span class="chip wait">${h(x.reason)}</span><span class="act">${h(x.action)}</span></div>`
        : `<div class="srow"><span>${h(x.store)}</span><span class="chip wait">${h(x.reason)}</span></div>`).join('')}</div>
      <div class="btns"><div class="btn ghost">${h(s.buttons[0])}</div><div class="btn primary">${h(s.buttons[1])}</div></div></div>`;
  // Today's briefing list (step 1 of cards without photo comparison) and the checklist task (step 3).
  if (s.kind === 'brief') return `<div class="mock visual" data-layer="screen"><div class="t"><span>${h(s.title)}</span><span>${h(s.time)}</span></div>
      <div class="m">${h(s.headline)}</div><div>${s.rows.map(r => `<div class="srow"><span>${h(r.store)}</span><span class="chip wait">${h(r.item)}</span></div>`).join('')}</div></div>`;
  if (s.kind === 'checklist') return `<div class="mock visual" data-layer="screen"><div class="t"><span>${h(s.title)}</span><span class="chip done">${h(s.badge)}</span></div>
      <div><div class="m" style="font-size:23px">${h(s.task)}</div><div class="s" style="margin-top:4px">${h(s.meta)}</div></div>
      <div class="checks">${s.items.map(x => `<div class="ck"><i>${icon('check', 16, '#15803d', 3)}</i><span>${h(x)}</span></div>`).join('')}</div></div>`;
  return `<div class="mock visual" data-layer="screen"><div class="t"><span>${h(s.title)}</span><span class="chip done">${h(s.badge)}</span></div>
      <div style="display:flex;gap:18px;align-items:center">${half(ctx, 'left', 96)}
      <div><div class="m" style="font-size:23px">${h(s.task)}</div><div class="s" style="display:flex;gap:6px;align-items:center;margin-top:4px">${icon('camera', 20, '#6b7280', 2)}${h(s.meta)}</div></div></div></div>`;
}

function promisePage(ctx, p) {
  const { ir } = ctx;
  const s = p.visual.screen;
  return `<section class="page" data-page="1">
  <div class="lockup" data-layer="chrome"><img class="mascot visual" data-asset="${esc(p.mascot.asset)}" src="${ctx.image('r6')}" alt=""><div><b>${h(ir.sender.product)}</b><span class="desc">${h(p.descriptor)}</span></div></div>
  ${ctx.tokens ? `<div class="client-tag" data-layer="chrome">${ctx.swatch}<span>${h(ir.chrome.context)}</span></div>` : ''}
  ${headline(p, 262, 56)}
  ${p.support ? `<p class="lead" data-layer="copy" style="top:414px;font-size:26px;color:var(--sub)">${h(p.support)}</p>` : ''}
  <div class="halo" style="left:190px;top:560px;width:700px;height:700px"></div>
  <span class="label" data-layer="label" style="left:742px;top:600px">${h(p.visual.example_label)}</span>
  ${phone(screenOverview(ctx, s), { left: 360, top: 500 })}
  <div class="hint" data-layer="copy" style="top:1282px">${icon('mail', 34, '#374151', 2)}<span>${h(p.cta)}</span></div>
  ${foot(ctx, 1)}
</section>`;
}

// Pages 2 and 3 keep the scene, phone and 3 columns at the same position and size (structure principle 6, before/after in one composition).
const SCENE = { top: 404, height: 600 };
const PHONE23 = { left: 652, top: 440, scale: 0.83 };
const COLS23 = 1078;

function painPage(ctx, p) {
  return `<section class="page" data-page="2">${chrome(ctx)}
  ${headline(p)}
  ${p.observed ? `<p class="lead" data-layer="copy" style="top:278px">${h(p.observed.text)}</p>` : ''}
  <div class="scene visual" data-scene="${esc(p.visual.scene)}" style="top:${SCENE.top}px;height:${SCENE.height}px"><img src="${ctx.image(p.visual.scene)}" alt=""></div>
  <span class="label" data-layer="label" style="left:96px;top:${SCENE.top + 22}px">${h(p.visual.example_label)}</span>
  ${phone(screenChat(ctx, p.visual.screen), { ...PHONE23, layer: 'scene' })}
  <p class="cols-title" data-layer="copy" style="top:${COLS23 - 50}px;left:96px">${h(p.captions_title)}</p>
  <div class="cols" style="top:${COLS23}px">${p.captions.map(c => `<div class="col"><div class="bubble visual">${icon(c.icon, 46, '#374151', 1.9)}</div><p data-layer="copy">${h(c.text)}</p></div>`).join('')}</div>
  ${foot(ctx, 2)}
</section>`;
}

function afterPage(ctx, p) {
  return `<section class="page" data-page="3">${chrome(ctx)}
  ${headline(p)}
  <div class="guide" style="top:268px"><div class="ava mascot visual" data-asset="${esc(p.mascot.asset)}"><img src="${ctx.image('r6')}" alt=""></div><div data-layer="copy"><div class="who">${h(p.guide.name)}</div><p>${h(p.guide.text)}</p></div></div>
  <div class="scene visual" data-scene="${esc(p.visual.scene)}" style="top:${SCENE.top}px;height:${SCENE.height}px"><img src="${ctx.image(p.visual.scene)}" alt=""></div>
  <span class="label" data-layer="label" style="left:96px;top:${SCENE.top + 22}px">${h(p.visual.scene_label)}</span>
  <span class="label" data-layer="label" style="left:${PHONE23.left + 34}px;top:${PHONE23.top + 740 * PHONE23.scale - 26}px">${h(p.visual.example_label)}</span>
  ${phone(screenStatus(ctx, p.visual.screen), { ...PHONE23, id: 'p3phone' })}
  ${p.callouts.map(c => `<div class="marker" data-layer="copy" data-for="${esc(c.target)}">${c.n}</div>`).join('')}
  <div class="cols" data-layer="copy" style="top:${COLS23}px">${p.callouts.map(c => `<div class="col"><div class="num">${c.n}</div><p data-layer="copy">${h(c.text)}</p></div>`).join('')}</div>
  ${foot(ctx, 3)}
</section>`;
}

function methodPage(ctx, p) {
  const tops = [0, 300, 620];
  const ava = st => st.actor_kind === 'mascot'
    ? `<div class="ava mascot visual" data-asset="${esc(p.mascot.asset)}"><img src="${ctx.image('r6')}" alt=""></div>`
    : `<div class="ava visual">${icon(st.actor_kind, 36, '#374151', 1.9)}</div>`;
  return `<section class="page" data-page="4">${chrome(ctx)}
  ${headline(p)}
  <div class="ctx-line" data-layer="copy" style="top:276px">${icon('hq', 30, '#374151', 2)}<span>${h(p.context)}</span></div>
  <span class="label" data-layer="label" style="left:${1008 - 262}px;top:372px">${h(p.example_label)}</span>
  <div class="flow" style="top:424px;height:800px">
    ${p.steps.slice(0, -1).map((_, i) => `<div class="rail" style="top:${tops[i] + 62}px;height:${tops[i + 1] - tops[i] - 70}px"></div>`).join('')}
    ${p.steps.map((st, i) => `<div class="step" style="top:${tops[i]}px"><div class="actor" data-layer="copy"><div class="who"><div class="num">${st.n}</div>${ava(st)}<span class="name">${h(st.actor)}${st.actor_sub ? `<span class="sub">${h(st.actor_sub)}</span>` : ''}</span></div><p>${h(st.caption)}</p></div>${mock(ctx, st.screen)}</div>`).join('')}
  </div>
  <p class="lead after-flow" data-layer="copy" style="top:1250px;font-weight:600">${icon('store', 30, '#374151', 2)} ${h(p.support)}</p>
  ${foot(ctx, 4)}
</section>`;
}

function reassurePage(ctx, p) {
  // Answers come from the supplier, so the answer mark is a letter instead of the mascot face (structure decision 7).
  // IRs without answer_mark keep the earlier mascot mark.
  const answerMark = p.answer_mark
    ? `<div class="ava mark" data-layer="copy">${h(p.answer_mark)}</div>`
    : `<div class="ava mascot visual" data-asset="${esc(p.mascot.asset)}"><img src="${ctx.image('r6')}" alt=""></div>`;
  const tile = c => `<div class="tile"><div class="tile-ic visual ${c.kind === 'app' ? 'mascot' : ''}" ${c.kind === 'app' ? `data-asset="${esc(p.mascot.asset)}"` : ''}>${c.kind === 'app' ? `<img src="${ctx.image('r6')}" alt="">` : icon('customer', 44, '#374151', 1.9)}</div><div data-layer="copy"><b>${h(c.title)}</b><span>${h(c.text)}</span></div></div>`;
  return `<section class="page" data-page="5">${chrome(ctx)}
  ${headline(p)}
  <div class="coexist" style="top:300px">${tile(p.coexist[0])}<div class="plus" data-layer="copy">+</div>${tile(p.coexist[1])}</div>
  <div class="chat" style="top:548px">${p.qa_title ? `<p class="qa-title" data-layer="copy">${h(p.qa_title)}</p>` : ''}${p.qa.map(x => `<div class="qa"><div class="q" data-layer="copy">${h(x.q)}</div><div class="a">${answerMark}<p data-layer="copy">${h(x.a)}</p></div></div>`).join('')}</div>
  ${foot(ctx, 5)}
</section>`;
}

function startPage(ctx, p) {
  const { ir } = ctx;
  const total = p.timeline.reduce((n, t) => n + t.weeks, 0);
  const seg = (t, i) => `<div style="width:${(t.weeks / total) * 100}%;background:${i === 0 ? 'var(--line)' : 'var(--ink)'};color:${i === 0 ? 'var(--ink)' : '#fff'}">${h(t.name)}<span style="margin-left:10px">${h(t.duration)}</span></div>`;
  return `<section class="page" data-page="6">${chrome(ctx)}
  ${headline(p)}
  <div class="bar visual" data-layer="copy" style="top:290px">${p.timeline.map(seg).join('')}</div>
  <div class="conds" data-layer="copy" style="top:400px">${p.conditions.map(c => `<span class="cond">${icon('check', 26, '#15803d', 2.6)}${h(c)}</span>`).join('')}</div>
  <p class="cols-title" data-layer="copy" style="top:566px;color:var(--ink);font-size:30px;font-weight:800">${h(p.metrics_title)}</p>
  <div class="cols" style="top:620px">${p.metrics.map(m => `<div class="col"><div class="bubble visual">${icon(m.icon, 44, '#374151', 1.9)}</div><p data-layer="copy">${h(m.text)}</p></div>`).join('')}</div>
  <div class="cta" style="top:850px${p.qr ? '' : ';min-height:270px;gap:36px'}"><div class="t" data-layer="copy">${icon('mail', 44, '#ffffff', 2)}<b>${h(p.cta)}</b></div>
    ${p.qr ? `<div class="qr"><div class="box visual" data-layer="${p.qr.url ? 'visual' : 'placeholder'}">${p.qr.url ? `<img style="width:100%;height:100%;object-fit:contain" src="${ctx.image('qr')}" alt="">` : h(p.qr.placeholder)}</div><span data-layer="copy">${h(p.qr.label)}</span></div>` : `<p data-layer="copy" style="width:280px;flex:none;font-size:26px;line-height:1.6">${h(p.cta_detail ?? '')}</p>`}</div>
  ${p.link ? `<div class="linkrow" style="top:1176px"><b data-layer="copy">${h(p.link.label)}</b>${p.link.url ? `<a href="${esc(p.link.url)}" data-layer="copy" style="color:#374151;text-decoration:underline;text-underline-offset:4px">${h(p.link.text ?? '자료 열기')}</a>` : `<span data-layer="placeholder">${h(p.link.placeholder)}</span>`}</div>` : `<p class="lead" data-layer="copy" style="top:1176px;font-size:26px">${h(p.contact_note ?? '')}</p>`}
  <div class="signoff" data-layer="chrome" style="top:1250px"><img class="mascot visual" data-asset="${esc(p.mascot.asset)}" src="${ctx.image('r6')}" alt=""><div><b>${h(ir.sender.product)}</b><span>${h(ir.sender.tagline)}</span></div></div>
  ${foot(ctx, 6, p.footer)}
</section>`;
}

export const PAGE_ROLES = Object.freeze(['promise', 'pain', 'after', 'method', 'reassure', 'start']);
const PAGES = { promise: promisePage, pain: painPage, after: afterPage, method: methodPage, reassure: reassurePage, start: startPage };

// Page 3 markers sit outside the left edge of the phone, at the height of their target element inside the screen.
const placeMarkers = `
for (const m of document.querySelectorAll('.marker')) {
  const page = m.closest('.page'); const pr = page.getBoundingClientRect();
  const ph = page.querySelector('.phone').getBoundingClientRect();
  const t = page.querySelector('[data-target="' + m.dataset.for + '"]').getBoundingClientRect();
  m.style.left = (ph.left - pr.left - 22) + 'px';
  m.style.top = (t.top - pr.top + t.height / 2 - 20) + 'px';
}`;

// Page 4 steps are stacked from the top by their real height, because fixed positions overlap when a screen card grows.
// The rails and the sentence below the steps follow the stacked result. This must run after the font is applied.
const STEP_GAP = 20;
const stackSteps = `
function stackSteps() {
  for (const flow of document.querySelectorAll('.flow')) {
    const tops = [];
    let y = 0;
    for (const st of flow.querySelectorAll('.step')) { st.style.top = y + 'px'; tops.push(y); y += st.getBoundingClientRect().height + ${STEP_GAP}; }
    flow.querySelectorAll('.rail').forEach((r, i) => { r.style.top = (tops[i] + 62) + 'px'; r.style.height = (tops[i + 1] - tops[i] - 70) + 'px'; });
    const after = flow.closest('.page').querySelector('.after-flow');
    if (after) after.style.top = (flow.offsetTop + y - ${STEP_GAP} + 26) + 'px';
  }
}
document.fonts.ready.then(stackSteps);`;

function context(ir, images, theme) {
  const tokens = theme?.tokens ?? null;
  return {
    ir,
    terms: { ...DEFAULT_TERMS, ...ir.terms },
    tokens,
    swatch: tokens ? '<i class="swatch"></i>' : '',
    pair: pairedScene(ir.assets?.scenes),
    image(key) {
      const src = key !== undefined && Object.hasOwn(images, key) ? images[key] : undefined;
      if (typeof src !== 'string' || !src) throw new BookletError('RENDER_IMAGE_MISSING', `Image '${key}' used by the booklet was not provided`, { image: key });
      return src;
    },
  };
}

// images: data URLs keyed by 'r6' (the mascot) and by the scene keys of ir.assets.scenes. font: base64 of the woff2 font.
export function buildBookletHtml(ir, { font, images = {}, theme = brandTheme(ir.company?.brand_design) } = {}) {
  if (typeof font !== 'string' || !font) throw new BookletError('RENDER_FONT_MISSING', 'The booklet font (base64 woff2) is required');
  const roles = ir.pages.map(p => p.role);
  for (const [i, role] of roles.entries()) {
    if (!Object.hasOwn(PAGES, role)) throw new BookletError('RENDER_ROLE_UNKNOWN', `Unknown page role '${role}' at pages[${i}]`, { page: i, role, known: PAGE_ROLES });
  }
  // Page numbers, the shared page 2/3 composition and the copy budgets assume the order of the 6-page structure (structure v0.1).
  if (roles.join() !== PAGE_ROLES.join()) throw new BookletError('RENDER_PAGE_ORDER', `Pages must follow the order ${PAGE_ROLES.join(', ')}`, { roles, expected: PAGE_ROLES });
  const ctx = context(ir, images, theme);
  const body = ir.pages.map(p => PAGES[p.role](ctx, p)).join('\n');
  const title = `${ir.chrome.wordmark} · ${ir.chrome.context}`;
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css(font)}${ctx.tokens ? brandCss(ctx.tokens) : ''}</style></head>
<body>${body}<script>${placeMarkers}${stackSteps}</script></body></html>`;
  return { html, title };
}
