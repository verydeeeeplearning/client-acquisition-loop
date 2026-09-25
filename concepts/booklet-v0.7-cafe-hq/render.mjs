import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const out = path.join(repo, 'output/pdf/booklet-v0.7-cafe-hq');
const pdfName = 'booklet-v0.7-cafe-hq.pdf';
const data = JSON.parse(await fs.readFile(path.join(here, 'content_ir.json'), 'utf8'));
const total = data.pages.length;

const h = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const two = n => String(n).padStart(2, '0');

// Pretendard는 StoreManager 작업 트리의 폰트를 사용한다. 파일이 없으면 Noto Sans KR로 렌더링하고 결과에 기록한다.
async function fontCss() {
  const candidates = [process.env.CAL_PRETENDARD_PATH, path.join(repo, 'runtime/content-ideation-storemanager/web/app/fonts/PretendardVariable.woff2')].filter(Boolean);
  for (const candidate of candidates) {
    const bytes = await fs.readFile(candidate).catch(() => null);
    if (bytes) return { family: 'Pretendard', source: candidate, css: `@font-face{font-family:'Pretendard';src:url(data:font/woff2;base64,${bytes.toString('base64')}) format('woff2');font-weight:45 920;font-style:normal;font-display:block}` };
  }
  const root = path.dirname(require.resolve('@fontsource/noto-sans-kr/package.json'));
  const blocks = [];
  for (const weight of [400, 700]) {
    let css = await fs.readFile(path.join(root, `${weight}.css`), 'utf8');
    for (const match of [...css.matchAll(/url\(([^)]+)\)/g)]) {
      const bytes = await fs.readFile(path.resolve(root, match[1].replace(/["']/g, '')));
      css = css.replace(match[0], `url(data:font/woff2;base64,${bytes.toString('base64')})`);
    }
    blocks.push(css);
  }
  return { family: 'Noto Sans KR', source: '@fontsource/noto-sans-kr', css: blocks.join('\n') };
}

function headline(page) {
  let marked = false;
  const lines = page.headline.map(line => {
    const safe = h(line);
    const mark = page.emphasis ? h(page.emphasis) : '';
    const at = mark && !marked ? safe.indexOf(mark) : -1;
    if (at < 0) return `<span class="line">${safe}</span>`;
    marked = true;
    return `<span class="line">${safe.slice(0, at)}<em class="${page.emphasis_tone ?? 'action'}">${mark}</em>${safe.slice(at + mark.length)}</span>`;
  });
  return `<h1>${lines.join('')}</h1>`;
}

const top = page => `<header class="top"><span class="mark"><i></i>${h(data.sender.product)}</span><span class="section">${h(page.section)}</span></header>`;
// 가상 업체로 만든 표본은 헌장 9장 9번에 따라 표지와 모든 바닥글에 가상 표시를 넣는다.
const fictional = data.company.is_fictional ? data.company.fictional_label : '';
const foot = page => `<footer class="foot"><span>${h(page.footer)}${fictional ? ` · <b class="fict">${h(fictional)}</b>` : ''}</span><span>${two(page.number)} / ${two(total)}</span></footer>`;
const tag = text => `<span class="tag">${h(text)}</span>`;

function cover(p) {
  const pending = new Set(p.grid_pending.map(store => store.no));
  const cells = Array.from({ length: p.grid_total }, (_, i) => {
    const no = i + 1;
    return pending.has(no)
      ? `<div class="cell pending"><span class="no">${two(no)}</span><strong>${h(p.grid_pending_label)}</strong></div>`
      : `<div class="cell done"><span class="no">${two(no)}</span></div>`;
  }).join('');
  return `<section class="page dark cover">${top(p)}
    <div class="badge"><i style="background:${h(data.company.brand_color)}"></i>${h(p.badge)}${fictional ? `<em class="fict">${h(fictional)}</em>` : ''}</div>
    ${headline(p)}
    <p class="lead">${h(p.support)}</p>
    <div class="grid-panel">
      <div class="gp-head"><strong>${h(p.grid_title)}</strong>${tag(p.example_label)}</div>
      <div class="store-grid">${cells}</div>
      <div class="gp-legend"><span><i class="sw done"></i>${h(p.grid_done_label)} ${p.grid_total - p.grid_pending.length}${h(p.grid_unit)}</span><span><i class="sw pending"></i>${h(p.grid_pending_label)} ${p.grid_pending.length}${h(p.grid_unit)}</span><span class="gp-note">${h(p.grid_note)}</span></div>
    </div>
    <ol class="toc">${p.toc.map(item => `<li><span>${h(item.n)}</span>${h(item.t)}</li>`).join('')}</ol>
    ${foot(p)}</section>`;
}

function pain(p) {
  const items = p.timeline.map(item => `<li class="tl-item ${item.tone ?? ''}">
      <span class="tl-when">${h(item.when)}</span><span class="tl-dot"></span>
      <div class="tl-card"><span class="tl-who">${h(item.who)}</span><p>${h(item.what)}</p>
        ${item.dots ? `<div class="dots">${'<i></i>'.repeat(item.dots)}</div>` : ''}
        <div class="count"><span>${h(item.count_label)}</span><strong>${item.count}<b>${h(item.unit)}</b></strong></div>
      </div></li>`).join('');
  return `<section class="page pain">${top(p)}${headline(p)}
    <p class="example-note">${h(p.example_note)}</p>
    <ol class="timeline">${items}</ol>
    <div class="block"><span class="kicker">${h(p.consequence_title)}</span>
      <ol class="rows">${p.consequences.map((c, i) => `<li><span class="idx">${two(i + 1)}</span><div><strong>${h(c.title)}</strong><span>${h(c.detail)}</span></div></li>`).join('')}</ol>
    </div>
    <div class="cause"><div><span class="kicker">${h(p.cause_title)}</span><p>${h(p.cause)}</p></div>
      <div class="places">${p.cause_places.map(x => `<div><span>${h(x.label)}</span><strong>${h(x.place)}</strong></div>`).join('')}</div>
    </div>
    ${foot(p)}</section>`;
}

function workflow(p) {
  const lane = (label, steps, kind) => `<div class="lane ${kind}"><span class="lane-label">${h(label)}</span><ol>${steps.map((step, i) => `<li><span class="step-no">${i + 1}</span><span>${h(step)}</span></li>`).join('')}</ol></div>`;
  const s = p.screen;
  return `<section class="page workflow">${top(p)}${headline(p)}
    <div class="compare">${lane(p.before_label, p.before, 'before')}${lane(p.after_label, p.after, 'after')}</div>
    <div class="screen">
      <div class="app-bar"><span class="mark"><i></i>${h(data.sender.product)}</span><span class="ctx">${h(s.context)}</span>${tag(p.example_label)}</div>
      <div class="app-body">
        <div class="app-head"><div><strong>${h(s.title)}</strong><span>${h(s.subtitle)}</span></div><span class="fresh">${h(s.freshness)}</span></div>
        <div class="rail">${s.stats.map(x => `<div class="stat ${x.tone ?? ''}"><span>${h(x.label)}${x.chip ? `<em class="chip">${h(x.chip)}</em>` : ''}</span><strong>${h(x.value)}</strong></div>`).join('')}</div>
        <table class="list"><thead><tr>${s.columns.map(c => `<th>${h(c)}</th>`).join('')}</tr></thead>
          <tbody>${s.rows.map(r => `<tr><td>${h(r.store)}</td><td><span class="status">${h(r.state)}</span></td><td>${h(r.next)}</td></tr>`).join('')}</tbody></table>
        <p class="screen-note">${h(s.note)}</p>
        <div class="app-action"><span class="evidence">${h(s.evidence)}</span><span class="btn">${h(s.action)}</span></div>
      </div>
    </div>
    <div class="roles">${p.roles.map(r => `<div><span>${h(r.role)}</span><p>${h(r.change)}</p></div>`).join('')}</div>
    ${foot(p)}</section>`;
}

function sparklines(m) {
  const width = 240, height = 30;
  const all = m.stores.flatMap(s => s.trend);
  const min = Math.min(...all), max = Math.max(...all);
  const points = trend => trend.map((v, i) => `${(i * width / (trend.length - 1)).toFixed(1)},${(height - 3 - (v - min) / (max - min) * (height - 6)).toFixed(1)}`).join(' ');
  return m.stores.map(s => `<div class="spark ${s.tone ?? ''}"><span>${h(s.name)}</span><svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><polyline points="${points(s.trend)}"/></svg><em>${s.last ? h(s.last) : ''}</em></div>`).join('');
}

function matrix(m) {
  const hit = new Set(m.hits.map(([r, c]) => `${r}:${c}`));
  const head = `<div class="mx-row head"><span></span>${m.cols.map(c => `<span>${h(c)}</span>`).join('')}<span></span></div>`;
  const rows = m.rows.map((label, r) => `<div class="mx-row ${r === m.highlight_row ? 'hl' : ''}"><span class="mx-label">${h(label)}</span>${m.cols.map((_, c) => `<span>${hit.has(`${r}:${c}`) ? '<i></i>' : ''}</span>`).join('')}<em>${r === m.highlight_row ? h(m.flag) : ''}</em></div>`).join('');
  return head + rows;
}

function solutions(p) {
  const labels = p.row_labels;
  const card = c => `<article class="sol"><span class="area">${h(c.area)}</span><h2>${h(c.title)}</h2>
      <div class="mini ${c.mini.kind}"><div class="mini-head"><span>${h(c.mini.label)}</span>${tag(c.mini.example_label)}</div>${c.mini.kind === 'sparklines' ? sparklines(c.mini) : matrix(c.mini)}<p class="mini-source">${h(c.mini.source)}</p></div>
      <dl><dt>${h(labels.scene)}</dt><dd>${h(c.scene)}</dd><dt>${h(labels.change)}</dt><dd>${h(c.change)}</dd><dt>${h(labels.result)}</dt><dd class="result">${h(c.result)}</dd></dl>
    </article>`;
  const head = `<span class="corner"></span>${p.loop.map((step, i) => `<span class="hd"><b>${two(i + 1)}</b>${h(step)}</span>`).join('')}`;
  const rows = p.loop_rows.map(row => `<span class="rl ${row.hero ? 'hero' : ''}">${h(row.name)}</span>${row.cells.map(cell => `<span class="c ${row.hero ? 'hero' : ''}">${h(cell)}</span>`).join('')}`).join('');
  return `<section class="page solutions">${top(p)}${headline(p)}
    <div class="sols">${p.cards.map(card).join('')}</div>
    <div class="loop"><p class="loop-title">${h(p.loop_label)}</p><div class="loop-grid">${head}${rows}</div></div>
    ${foot(p)}</section>`;
}

function results(p) {
  const weeks = p.timeline.reduce((sum, t) => sum + t.weeks, 0);
  return `<section class="page results">${top(p)}${headline(p)}
    <div class="plan">
      <div class="pb">${p.timeline.map((t, i) => `<div class="${i === 0 ? 'base' : 'run'}" style="flex:${t.weeks}"><span>${h(t.name)}</span><b>${h(t.duration)}</b></div>`).join('')}</div>
      <div class="weeks">${Array.from({ length: weeks }, (_, i) => `<span>${i + 1}${h(p.week_label)}</span>`).join('')}</div>
      <div class="pb-notes">${p.timeline.map(t => `<span style="flex:${t.weeks}">${h(t.note)}</span>`).join('')}</div>
    </div>
    <ol class="metrics">${p.metrics.map((m, i) => `<li class="metric"><span class="num">${two(i + 1)}</span>
      <div><strong>${h(m.title)}</strong><span class="label">${h(p.metric_labels.how)}</span><p>${h(m.how)}</p></div>
      <div class="rec"><span>${h(p.metric_labels.record)}</span><b>${h(m.record)}</b></div></li>`).join('')}</ol>
    <p class="note">${h(p.baseline)}</p>
    <div class="report"><div class="report-head"><span class="kicker">${h(p.report.title)}</span>${tag(p.report.tag)}</div>
      <table><thead><tr>${p.report.columns.map(c => `<th>${h(c)}</th>`).join('')}</tr></thead>
        <tbody>${p.metrics.map(m => `<tr><td>${h(m.title)}</td>${p.report.columns.slice(1).map(() => `<td class="empty">${h(p.report.placeholder)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    </div>
    ${foot(p)}</section>`;
}

function pilot(p) {
  return `<section class="page dark pilot">${top(p)}${headline(p)}
    <div class="scope">${p.scope.map(x => `<div><span>${h(x.label)}</span><strong>${h(x.value)}</strong></div>`).join('')}</div>
    <div class="phase-bar">${p.phases.map(x => `<div style="flex:${x.weight}">${h(x.name)} ${h(x.duration)}</div>`).join('')}</div>
    <div class="phase-cols">${p.phases.map(x => `<div><h3>${h(x.name)}<span>${h(x.duration)}</span></h3><ul>${x.items.map(item => `<li>${h(item)}</li>`).join('')}</ul></div>`).join('')}</div>
    <div class="faq"><span class="kicker">${h(p.faq_title)}</span><div class="faq-grid">${p.faq.map(x => `<div><strong>${h(x.q)}</strong><p>${h(x.a)}</p></div>`).join('')}</div></div>
    <div class="cta"><div><strong>${p.cta.map(h).join('<br>')}</strong><p>${h(p.cta_support)}</p><div class="demo"><span>${h(p.demo_label)}</span><b>${h(p.demo_link)}</b></div></div><div class="qr">${h(p.qr_label)}</div></div>
    ${foot(p)}</section>`;
}

const style = `
  :root{--canvas:#F3F3F3;--panel:#FFFFFF;--inverse:#202426;--text:#1E2124;--text2:#636363;--line:rgba(30,33,36,.14);--line2:rgba(30,33,36,.28);--action:#2B5945;--action-tint:#E4ECE8;--warning:#B7642E;--warning-tint:#F6EAE1;--inv-text:#F3F3F3;--inv-text2:#A7ADB0;--inv-line:rgba(243,243,243,.16);--inv-panel:#2A2F32;--action-dark:#8CC3A6;--warning-dark:#E39A6B}
  *{box-sizing:border-box}html,body{margin:0;padding:0}
  body{background:#D6D6D6;color:var(--text);font-family:'Pretendard','Noto Sans KR','Apple SD Gothic Neo',sans-serif;font-variant-numeric:tabular-nums;word-break:keep-all;overflow-wrap:break-word;-webkit-font-smoothing:antialiased}
  h1,h2,h3,p,ol,ul,dl,dd{margin:0;padding:0}ol,ul{list-style:none}
  .page{position:relative;width:1080px;height:1440px;overflow:hidden;padding:60px 72px 0;background:var(--canvas);break-after:page;page-break-after:always}
  .page:last-child{break-after:auto;page-break-after:auto}
  .dark{background:var(--inverse);color:var(--inv-text)}
  .top{display:flex;justify-content:space-between;align-items:center;padding-bottom:18px;border-bottom:1px solid var(--line);font-size:18px}
  .dark .top{border-color:var(--inv-line)}
  .mark{display:inline-flex;align-items:center;gap:10px;font-size:20px;font-weight:700;letter-spacing:-.01em}
  .mark i{display:inline-block;width:14px;height:14px;background:var(--action)}
  .dark .mark i{background:var(--action-dark)}
  .section{color:var(--text2);font-weight:500}.dark .section{color:var(--inv-text2)}
  .foot{position:absolute;left:72px;right:72px;bottom:40px;display:flex;justify-content:space-between;padding-top:16px;border-top:1px solid var(--line);font-size:16px;color:var(--text2)}
  .dark .foot{border-color:var(--inv-line);color:var(--inv-text2)}
  h1{margin-top:60px;font-size:62px;line-height:1.17;font-weight:640;letter-spacing:-.035em}
  h1 .line{display:block;white-space:nowrap}
  h1 em{font-style:normal}h1 em.action{color:var(--action)}h1 em.warning{color:var(--warning)}
  .dark h1 em.action{color:var(--action-dark)}.dark h1 em.warning{color:var(--warning-dark)}
  .kicker{display:block;font-size:17px;font-weight:650;color:var(--text2);letter-spacing:.01em}
  .dark .kicker{color:var(--inv-text2)}
  .tag{display:inline-block;padding:3px 8px;border:1px solid var(--line2);border-radius:2px;font-size:14px;font-weight:600;color:var(--text2);letter-spacing:.02em;white-space:nowrap}
  .dark .tag{border-color:var(--inv-line);color:var(--inv-text2)}

  .badge{display:inline-flex;align-items:center;gap:12px;margin-top:84px;padding:10px 16px;border:1px solid var(--inv-line);border-radius:2px;font-size:19px;font-weight:600}
  .badge i{display:inline-block;width:16px;height:16px}
  .cover h1{margin-top:32px;font-size:64px}
  .lead{margin-top:26px;font-size:23px;line-height:1.55;color:var(--inv-text2);max-width:820px}
  .grid-panel{margin-top:60px;padding:26px 26px 22px;background:var(--inv-panel);border:1px solid var(--inv-line);border-radius:4px}
  .badge .fict{font-style:normal;margin-left:6px;padding:2px 8px;border:1px solid var(--warning-dark);border-radius:2px;color:var(--warning-dark);font-size:15px;font-weight:650}
  .foot .fict{font-weight:650;color:var(--warning)}.dark .foot .fict{color:var(--warning-dark)}
  .gp-head{display:flex;justify-content:space-between;align-items:center}.gp-head strong{font-size:21px;font-weight:620}
  .store-grid{display:grid;grid-template-columns:repeat(8,1fr);gap:8px;margin-top:18px}
  .cell{height:92px;border-radius:2px;padding:8px 10px;display:flex;flex-direction:column;justify-content:space-between}
  .cell.done{background:var(--action)}.cell .no{font-size:14px;font-weight:600;color:rgba(255,255,255,.6)}
  .cell.pending{background:var(--warning);color:#fff}.cell.pending .no{color:rgba(255,255,255,.8)}
  .cell.pending strong{font-size:17px;font-weight:700;line-height:1.1}
  .gp-legend{display:flex;gap:26px;align-items:center;margin-top:18px;font-size:18px}
  .gp-legend span{display:inline-flex;align-items:center;gap:8px}
  .sw{display:inline-block;width:14px;height:14px;border-radius:2px}.sw.done{background:var(--action);outline:1px solid rgba(255,255,255,.25)}.sw.pending{background:var(--warning)}
  .gp-note{margin-left:auto;font-weight:650;color:var(--warning-dark)}
  .toc{display:grid;grid-template-columns:repeat(5,1fr);margin-top:56px;border-top:1px solid var(--inv-line)}
  .toc li{padding:14px 16px 0 0;font-size:17px;line-height:1.4;color:var(--inv-text2)}
  .toc li span{display:block;font-size:15px;font-weight:700;color:var(--inv-text);margin-bottom:4px}

  .example-note{margin-top:44px;font-size:18px;font-weight:600;color:var(--text2)}
  .timeline{position:relative;display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:18px}
  .timeline:before{content:'';position:absolute;left:0;right:0;top:48px;height:1px;background:var(--line2)}
  .tl-item{display:flex;flex-direction:column}
  .tl-when{font-size:24px;font-weight:650;letter-spacing:-.01em;line-height:1.3}
  .tl-dot{position:relative;z-index:1;width:12px;height:12px;background:var(--text);margin:11px 0 18px}
  .tl-item.warning .tl-dot{background:var(--warning)}
  .tl-card{flex:1;display:flex;flex-direction:column;background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:20px 22px 18px}
  .tl-item.warning .tl-card{border-color:var(--warning);box-shadow:inset 0 3px 0 var(--warning)}
  .tl-who{font-size:16px;font-weight:650;color:var(--text2)}
  .tl-card p{margin-top:8px;font-size:20px;line-height:1.5}
  .dots{display:grid;grid-template-columns:repeat(16,11px);gap:4px;margin-top:14px}
  .dots i{display:block;width:11px;height:11px;border-radius:1px;background:#BFC2C4}
  .count{margin-top:auto;padding-top:14px;display:flex;justify-content:space-between;align-items:flex-end;border-top:1px solid var(--line)}
  .count span{font-size:15px;font-weight:600;color:var(--text2);padding-bottom:6px}
  .count strong{font-size:48px;font-weight:650;letter-spacing:-.03em;line-height:1}
  .count b{font-size:21px;font-weight:600;margin-left:3px}
  .tl-item.warning .count strong{color:var(--warning)}
  .block{margin-top:52px}
  .rows{margin-top:12px;border-top:1px solid var(--line2)}
  .rows li{display:grid;grid-template-columns:60px 1fr;padding:17px 0;border-bottom:1px solid var(--line)}
  .idx{font-size:17px;font-weight:700;color:var(--warning);padding-top:4px}
  .rows strong{display:block;font-size:24px;font-weight:620;letter-spacing:-.02em}
  .rows li div span{display:block;margin-top:3px;font-size:18px;color:var(--text2)}
  .cause{margin-top:36px;display:grid;grid-template-columns:1.5fr 1fr;gap:36px;align-items:center;background:var(--inverse);color:var(--inv-text);border-radius:4px;padding:24px 28px}
  .cause .kicker{color:var(--warning-dark)}
  .cause p{margin-top:8px;font-size:21px;line-height:1.5}
  .places div{display:flex;justify-content:space-between;align-items:baseline;padding:10px 0;border-bottom:1px solid var(--inv-line)}
  .places div:first-child{border-top:1px solid var(--inv-line)}
  .places span{font-size:16px;color:var(--inv-text2)}.places strong{font-size:20px;font-weight:620}

  .compare{margin-top:52px;display:flex;flex-direction:column;gap:12px}
  .lane{display:grid;grid-template-columns:148px 1fr;align-items:stretch}
  .lane-label{display:flex;align-items:center;font-size:18px;font-weight:700}
  .before .lane-label{color:var(--text2)}.after .lane-label{color:var(--action)}
  .lane ol{display:grid;grid-template-columns:repeat(4,1fr);gap:24px}
  .lane li{position:relative;display:flex;align-items:center;gap:10px;min-height:72px;padding:10px 12px;border-radius:4px;font-size:18px;line-height:1.35;font-weight:500}
  .before li{border:1px dashed var(--line2);color:var(--text2)}
  .after li{background:var(--panel);border:1px solid var(--line);box-shadow:inset 0 3px 0 var(--action);font-weight:620}
  .lane li:not(:last-child):after{content:'';position:absolute;right:-19px;top:50%;width:14px;border-top:1px dashed var(--line2)}
  .after li:not(:last-child):after{border-top:2px solid var(--action)}
  .step-no{flex:0 0 auto;width:24px;height:24px;display:grid;place-items:center;font-size:13px;font-weight:700;border-radius:2px;background:rgba(30,33,36,.08);color:var(--text2)}
  .after .step-no{background:var(--action);color:#fff}
  .screen{margin-top:44px;background:var(--panel);border:1px solid var(--line2);border-radius:4px;overflow:hidden}
  .app-bar{display:flex;align-items:center;gap:14px;height:46px;padding:0 20px;background:var(--inverse);color:var(--inv-text);font-size:15px}
  .app-bar .mark{font-size:15px}.app-bar .mark i{width:10px;height:10px;background:var(--action-dark)}
  .app-bar .ctx{color:var(--inv-text2)}.app-bar .tag{margin-left:auto;border-color:var(--inv-line);color:var(--inv-text2)}
  .app-body{padding:22px 26px 22px}
  .app-head{display:flex;justify-content:space-between;align-items:flex-end;gap:20px}
  .app-head strong{display:block;font-size:28px;font-weight:650;letter-spacing:-.02em}
  .app-head span{display:block;margin-top:4px;font-size:16px;color:var(--text2)}
  .fresh{font-size:14px;color:var(--text2);white-space:nowrap}
  .rail{display:grid;grid-template-columns:repeat(3,1fr);margin-top:18px;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
  .stat{padding:12px 18px 12px 0;display:flex;flex-direction:column;gap:2px}
  .stat + .stat{padding-left:18px;border-left:1px solid var(--line)}
  .stat span{display:flex;align-items:center;gap:8px;font-size:15px;color:var(--text2)}
  .stat strong{font-size:38px;font-weight:650;letter-spacing:-.02em;line-height:1.15}
  .stat.warning strong{color:var(--warning)}
  .chip{font-style:normal;font-size:13px;font-weight:700;padding:2px 8px;border-radius:999px;background:var(--warning-tint);color:var(--warning)}
  .list{width:100%;border-collapse:collapse;margin-top:10px;font-size:17px}
  .list th{text-align:left;font-size:14px;font-weight:600;color:var(--text2);padding:8px 0;border-bottom:1px solid var(--line)}
  .list td{padding:15px 0;border-bottom:1px solid var(--line)}
  .list td:first-child{font-weight:650;width:22%}.list td:nth-child(2){width:32%}
  .status{display:inline-flex;align-items:center;gap:7px;color:var(--warning);font-weight:620}
  .status:before{content:'';width:8px;height:8px;background:var(--warning);border-radius:1px}
  .screen-note{display:flex;align-items:center;gap:8px;margin-top:12px;font-size:15px;color:var(--text)}
  .screen-note:before{content:'';flex:0 0 auto;width:8px;height:8px;background:var(--action);border-radius:1px}
  .app-action{display:flex;justify-content:space-between;align-items:center;gap:20px;margin-top:16px}
  .evidence{font-size:15px;color:var(--text2);line-height:1.4}
  .btn{display:inline-flex;align-items:center;height:46px;padding:0 18px;background:var(--action);color:#fff;border-radius:4px;font-size:17px;font-weight:650;white-space:nowrap}
  .roles{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:44px;padding-top:16px;border-top:1px solid var(--line2)}
  .roles span{display:block;font-size:17px;font-weight:700;color:var(--action)}
  .roles p{margin-top:6px;font-size:20px;line-height:1.45}

  .sols{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:44px}
  .sol{background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:24px 24px 22px;display:flex;flex-direction:column}
  .area{align-self:flex-start;font-size:15px;font-weight:700;color:var(--action);padding:4px 10px;background:var(--action-tint);border-radius:2px}
  .sol h2{margin-top:14px;font-size:26px;line-height:1.38;font-weight:650;letter-spacing:-.025em}
  .mini{margin-top:18px;padding:14px 16px;border:1px solid var(--line);border-radius:2px;background:#FAFAFA}
  .mini-head{display:flex;justify-content:space-between;align-items:center;font-size:14px;font-weight:650;color:var(--text2);margin-bottom:6px}
  .mini .tag{font-size:12px;padding:1px 6px}
  .spark{display:grid;grid-template-columns:62px 1fr 44px;align-items:center;gap:10px;height:32px;font-size:14px;color:var(--text2)}
  .spark svg{width:100%;height:28px}.spark polyline{fill:none;stroke:#A2A5A7;stroke-width:2.2;vector-effect:non-scaling-stroke}
  .spark.warning span{color:var(--warning);font-weight:700}.spark.warning polyline{stroke:var(--warning);stroke-width:2.6}
  .spark em{font-style:normal;font-size:14px;text-align:right;color:var(--text2);font-weight:600}.spark.warning em{color:var(--warning);font-weight:700}
  .mini-source{margin-top:6px;font-size:13px;color:var(--text2);text-align:right}
  .mx-row{display:grid;grid-template-columns:78px repeat(5,1fr) 92px;align-items:center;height:32px;font-size:14px;color:var(--text2)}
  .mx-row.head{height:22px;font-size:12px;font-weight:650}.mx-row.head span{text-align:center}
  .mx-row > span{display:flex;justify-content:center}.mx-row .mx-label{justify-content:flex-start}
  .mx-row i{display:block;width:12px;height:12px;border-radius:1px;background:#A2A5A7}
  .mx-row.hl{background:var(--warning-tint)}.mx-row.hl .mx-label{color:var(--warning);font-weight:700;padding-left:6px}.mx-row.hl i{background:var(--warning)}
  .mx-row em{font-style:normal;font-size:13px;font-weight:700;color:var(--warning);text-align:right;padding-right:6px}
  .sol dl{margin-top:16px}
  .sol dt{font-size:14px;font-weight:700;color:var(--text2);margin-top:12px;letter-spacing:.01em}
  .sol dd{margin-top:3px;font-size:18px;line-height:1.5}
  .sol dd.result{font-weight:650;color:var(--action)}
  .loop{margin-top:32px;padding:22px 24px 12px;background:var(--inverse);color:var(--inv-text);border-radius:4px}
  .loop-title{font-size:19px;font-weight:650}
  .loop-grid{display:grid;grid-template-columns:118px repeat(5,1fr);margin-top:12px}
  .loop-grid > span{padding:11px 10px 11px 0;border-bottom:1px solid var(--inv-line);font-size:16px;line-height:1.35}
  .loop-grid > span:nth-last-child(-n+6){border-bottom:0}
  .loop-grid .hd{position:relative;font-size:18px;font-weight:700;border-bottom:1px solid rgba(243,243,243,.4)}
  .loop-grid .hd b{display:block;font-size:12px;font-weight:650;color:var(--action-dark);margin-bottom:2px}
  .loop-grid .corner{border-bottom:1px solid rgba(243,243,243,.4)}
  .loop-grid .rl{font-weight:650;color:var(--inv-text2)}
  .loop-grid .c{color:var(--inv-text2)}
  .loop-grid .hero{color:var(--inv-text);font-weight:620}.loop-grid .rl.hero{color:var(--action-dark)}

  .plan{margin-top:48px}
  .pb{display:flex;gap:3px;height:54px}
  .pb div{display:flex;align-items:center;justify-content:space-between;padding:0 16px;font-size:18px;font-weight:650;color:#fff;border-radius:2px}
  .pb .base{background:#5E6366}.pb .run{background:var(--action)}
  .weeks{display:grid;grid-template-columns:repeat(8,1fr);margin-top:6px;font-size:13px;color:var(--text2)}
  .weeks span{padding-left:4px;border-left:1px solid var(--line2)}
  .pb-notes{display:flex;gap:3px;margin-top:10px;font-size:17px;color:var(--text)}
  .pb-notes span{padding-left:2px}
  .metrics{margin-top:40px;border-top:1px solid var(--line2)}
  .metric{display:grid;grid-template-columns:78px 1fr 248px;gap:22px;padding:20px 0;border-bottom:1px solid var(--line)}
  .metric .num{font-size:42px;font-weight:650;color:var(--action);line-height:1;letter-spacing:-.02em}
  .metric strong{display:block;font-size:27px;font-weight:650;letter-spacing:-.02em;line-height:1.3}
  .metric .label{display:block;margin-top:10px;font-size:14px;font-weight:700;color:var(--text2)}
  .metric p{margin-top:2px;font-size:19px;line-height:1.5}
  .rec{align-self:start;padding:12px 14px;background:var(--panel);border:1px solid var(--line);border-radius:2px}
  .rec span{display:block;font-size:14px;font-weight:700;color:var(--text2)}
  .rec b{display:block;margin-top:4px;font-size:17px;font-weight:620;line-height:1.4}
  .note{margin-top:24px;padding:18px 22px;background:var(--action-tint);border-left:3px solid var(--action);border-radius:2px;font-size:19px;line-height:1.55}

  .report{margin-top:32px}
  .report-head{display:flex;justify-content:space-between;align-items:center}
  .report table{width:100%;margin-top:10px;border-collapse:collapse;background:var(--panel);border:1px solid var(--line);font-size:17px}
  .report th{text-align:left;padding:10px 16px;font-size:14px;font-weight:650;color:var(--text2);border-bottom:1px solid var(--line2);background:#FAFAFA}
  .report td{padding:12px 16px;border-bottom:1px solid var(--line);font-weight:600}
  .report td:first-child{width:44%}
  .report td.empty{font-weight:500;color:#9A9D9F;font-size:15px}
  .report th + th,.report td + td{border-left:1px solid var(--line)}
  .scope{display:grid;grid-template-columns:0.8fr 0.8fr 1.5fr 1.2fr;margin-top:44px;border-top:1px solid var(--inv-line);border-bottom:1px solid var(--inv-line)}
  .scope div{padding:16px 0 16px 18px}.scope div:first-child{padding-left:0}.scope div + div{border-left:1px solid var(--inv-line)}
  .scope span{display:block;font-size:15px;color:var(--inv-text2)}
  .scope strong{display:block;margin-top:4px;font-size:29px;font-weight:650;letter-spacing:-.02em}
  .phase-bar{display:flex;gap:3px;height:42px;margin-top:36px}
  .phase-bar div{display:flex;align-items:center;padding:0 14px;font-size:16px;font-weight:650;border-radius:2px;white-space:nowrap}
  .phase-bar div:nth-child(1){background:#4A5054}.phase-bar div:nth-child(2){background:var(--action)}.phase-bar div:nth-child(3){background:transparent;border:1px solid rgba(243,243,243,.4)}
  .phase-cols{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:18px}
  .phase-cols h3{display:flex;align-items:baseline;gap:8px;font-size:21px;font-weight:650}
  .phase-cols h3 span{font-size:15px;font-weight:600;color:var(--inv-text2)}
  .phase-cols ul{margin-top:8px}
  .phase-cols li{position:relative;padding-left:14px;font-size:18px;line-height:1.6;color:var(--inv-text2)}
  .phase-cols li:before{content:'';position:absolute;left:0;top:.8em;width:6px;height:1px;background:var(--inv-text2)}
  .prepare{margin-top:36px}
  .prepare ol{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:12px}
  .prepare li{padding:14px 16px;border:1px solid var(--inv-line);border-radius:2px;font-size:19px;font-weight:620;line-height:1.4}
  .prepare li span{display:block;font-size:13px;font-weight:650;color:var(--action-dark);margin-bottom:6px}
  .faq{margin-top:40px}
  .faq-grid{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-top:12px;padding-top:14px;border-top:1px solid var(--inv-line)}
  .faq strong{display:block;font-size:19px;font-weight:650;line-height:1.4}
  .faq p{margin-top:6px;font-size:17px;line-height:1.55;color:var(--inv-text2)}
  .cta{margin-top:40px;display:grid;grid-template-columns:1fr 150px;gap:28px;align-items:center;background:var(--panel);color:var(--text);border-radius:4px;padding:28px 28px 26px}
  .cta strong{display:block;font-size:29px;line-height:1.38;font-weight:650;letter-spacing:-.025em}
  .cta p{margin-top:10px;font-size:18px;color:var(--text2)}
  .demo{display:flex;align-items:center;gap:10px;margin-top:16px;font-size:17px}
  .demo span{padding:3px 8px;background:var(--action-tint);color:var(--action);font-weight:700;border-radius:2px;font-size:14px}
  .demo b{color:var(--action);font-weight:650}
  .qr{width:150px;height:150px;border:1px dashed var(--line2);display:grid;place-items:center;font-size:14px;color:var(--text2);text-align:center}
  @page{size:1080px 1440px;margin:0}
  @media print{body{background:#fff}}
`;

const renderers = { cover, pain_scene: pain, workflow_change: workflow, more_solutions: solutions, results, pilot_start: pilot };
const font = await fontCss();
const body = data.pages.map(page => {
  const render = renderers[page.archetype];
  if (!render) throw new Error(`Unknown page archetype: ${page.archetype}`);
  return render(page);
}).join('');
const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(data.company.name)} 제안서 | 시각 시안 v0.7</title><style>${font.css}\n${style}</style></head><body>${body}</body></html>`;

await fs.mkdir(out, { recursive: true });
const htmlPath = path.join(here, 'booklet.html');
await fs.writeFile(htmlPath, html, 'utf8');

const browser = await chromium.launch({ headless: true, ...(process.env.CAL_BROWSER_EXECUTABLE ? { executablePath: process.env.CAL_BROWSER_EXECUTABLE } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1440 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(htmlPath).href);
  await page.evaluate(() => document.fonts.ready);
  const fontLoaded = await page.evaluate(family => document.fonts.check(`600 62px "${family}"`, '가'), font.family);
  if (!fontLoaded) throw new Error(`Font not loaded: ${font.family}`);
  const count = await page.locator('.page').count();
  if (count !== total) throw new Error(`Expected ${total} pages, rendered ${count}`);

  // 페이지 밖으로 나간 요소, 바닥글과 겹친 본문, 줄바꿈된 제목을 모두 오류로 처리한다.
  const problems = await page.locator('.page').evaluateAll(nodes => nodes.flatMap((section, index) => {
    const found = [];
    const pageRect = section.getBoundingClientRect();
    const footTop = section.querySelector('.foot').getBoundingClientRect().top;
    const name = el => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`;
    for (const el of section.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      if (r.left < pageRect.left - 1 || r.right > pageRect.right + 1 || r.top < pageRect.top - 1 || r.bottom > pageRect.bottom + 1) found.push({ page: index + 1, issue: 'outside_page', element: name(el) });
      if (!el.closest('.foot') && r.bottom > footTop - 12) found.push({ page: index + 1, issue: 'overlaps_footer', element: name(el), bottom: Math.round(r.bottom - pageRect.top), footTop: Math.round(footTop - pageRect.top) });
    }
    for (const line of section.querySelectorAll('h1 .line')) {
      if (line.scrollWidth > line.parentElement.clientWidth + 1) found.push({ page: index + 1, issue: 'headline_too_wide', text: line.textContent });
    }
    if (section.scrollHeight > section.clientHeight + 1) found.push({ page: index + 1, issue: 'page_scroll_overflow' });
    return found;
  }));
  const layout = await page.locator('.page').evaluateAll(nodes => nodes.map((section, index) => {
    const footTop = section.querySelector('.foot').getBoundingClientRect().top - section.getBoundingClientRect().top;
    const bottoms = [...section.children].filter(el => !el.classList.contains('foot')).map(el => el.getBoundingClientRect().bottom - section.getBoundingClientRect().top);
    return { page: index + 1, content_bottom: Math.round(Math.max(...bottoms)), footer_top: Math.round(footTop) };
  }));

  for (let index = 0; index < count; index++) await page.locator('.page').nth(index).screenshot({ path: path.join(out, `page-${two(index + 1)}.png`) });
  await page.pdf({ path: path.join(out, pdfName), width: '1080px', height: '1440px', printBackground: true, preferCSSPageSize: true });

  // 전체 쪽을 한 장으로 검토할 수 있도록 축소 이미지를 만든다. about:blank는 file 경로를 읽지 못하므로 PNG를 내장한다.
  const sheet = await browser.newPage({ viewport: { width: 1192, height: 1100 }, deviceScaleFactor: 1 });
  const thumbs = [];
  for (let i = 0; i < count; i++) thumbs.push(`<img style="width:360px;height:480px;display:block" src="data:image/png;base64,${(await fs.readFile(path.join(out, `page-${two(i + 1)}.png`))).toString('base64')}">`);
  await sheet.setContent(`<body style="margin:0;background:#D6D6D6"><div style="display:grid;grid-template-columns:repeat(3,360px);gap:24px;padding:32px">${thumbs.join('')}</div></body>`, { waitUntil: 'load' });
  await sheet.screenshot({ path: path.join(out, 'overview.png'), fullPage: true });

  if (problems.length) throw new Error(`Layout problems: ${JSON.stringify(problems.slice(0, 20))}`);
  console.log(JSON.stringify({ pages: count, font: font.family, font_source: path.relative(repo, font.source) || font.source, pdf: path.join(out, pdfName), png_dir: out, layout }));
} finally {
  await browser.close();
}
