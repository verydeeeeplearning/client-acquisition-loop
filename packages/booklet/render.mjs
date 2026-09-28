// Renders a booklet IR to HTML, six PNG pages, a PDF and an overview sheet, then runs
// layout checks. Ported from concepts/booklet-v0.7-cafe-hq/render.mjs, whose design the
// three-lens review approved; layout problems are returned as repair instructions.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const FONT_DIRECTORY = fileURLToPath(new URL('../../assets/fonts/', import.meta.url));
const sha256 = value => createHash('sha256').update(value).digest('hex');
export const h = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const two = n => String(n).padStart(2, '0');

let cachedFont;
// Pretendard ships in assets/fonts; Noto Sans KR is the recorded fallback.
export async function bookletFont({ directory = FONT_DIRECTORY } = {}) {
  if (cachedFont && directory === FONT_DIRECTORY) return cachedFont;
  const load = async () => {
    const bytes = await fs.readFile(path.join(directory, 'PretendardVariable.woff2')).catch(() => null);
    if (bytes) return { family: 'Pretendard', source: 'assets/fonts/PretendardVariable.woff2', sha256: sha256(bytes), license: await fs.readFile(path.join(directory, 'PRETENDARD-LICENSE.txt'), 'utf8'), css: `@font-face{font-family:'Pretendard';src:url(data:font/woff2;base64,${bytes.toString('base64')}) format('woff2');font-weight:45 920;font-style:normal;font-display:block}` };
    const root = path.dirname(require.resolve('@fontsource/noto-sans-kr/package.json'));
    const blocks = [];
    for (const weight of [400, 700]) {
      let css = await fs.readFile(path.join(root, `${weight}.css`), 'utf8');
      for (const match of [...css.matchAll(/url\(([^)]+)\)/g)]) css = css.replace(match[0], `url(data:font/woff2;base64,${(await fs.readFile(path.resolve(root, match[1].replace(/["']/g, '')))).toString('base64')})`);
      blocks.push(css);
    }
    return { family: 'Noto Sans KR', source: '@fontsource/noto-sans-kr', sha256: sha256(blocks.join('')), license: await fs.readFile(path.join(root, 'LICENSE'), 'utf8'), css: blocks.join('\n') };
  };
  const font = await load();
  if (directory === FONT_DIRECTORY) cachedFont = font;
  return font;
}

function headline(page) {
  let marked = false;
  const lines = page.headline.map(line => {
    const safe = h(line);
    const mark = h(page.emphasis);
    const at = mark && !marked ? safe.indexOf(mark) : -1;
    if (at < 0) return `<span class="line">${safe}</span>`;
    marked = true;
    return `<span class="line">${safe.slice(0, at)}<em class="${page.emphasis_tone}">${mark}</em>${safe.slice(at + mark.length)}</span>`;
  });
  return `<h1>${lines.join('')}</h1>`;
}
const tag = value => `<span class="tag">${h(value)}</span>`;

// Charts share one implementation; `size` switches between the cover panel and page 4 cards.
function sparklines(v, size) {
  const width = 240, height = size === 'large' ? 40 : 30;
  const all = v.series.flatMap(s => s.values);
  const min = Math.min(...all), max = Math.max(...all);
  const span = max - min || 1;
  const points = values => values.map((value, i) => `${(i * width / (values.length - 1)).toFixed(1)},${(height - 3 - (value - min) / span * (height - 6)).toFixed(1)}`).join(' ');
  return `<div class="sparks">${v.series.map(s => `<div class="spark ${s.tone ?? ''}"><span>${h(s.name)}</span><svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><polyline points="${points(s.values)}"/></svg><em>${h(s.last)}</em></div>`).join('')}</div>`;
}
function matrix(v) {
  const hit = new Set(v.hits.map(([r, c]) => `${r}:${c}`));
  const columns = `grid-template-columns:var(--mx-label) repeat(${v.cols.length},1fr) var(--mx-flag)`;
  const head = `<div class="mx-row head" style="${columns}"><span></span>${v.cols.map(c => `<span>${h(c)}</span>`).join('')}<span></span></div>`;
  const rows = v.rows.map((label, r) => `<div class="mx-row ${r === v.highlight_row ? 'hl' : ''}" style="${columns}"><span class="mx-label">${h(label)}</span>${v.cols.map((_, c) => `<span>${hit.has(`${r}:${c}`) ? '<i></i>' : ''}</span>`).join('')}<em>${r === v.highlight_row ? h(v.flag) : ''}</em></div>`).join('');
  return `<div class="matrix">${head}${rows}</div>`;
}
function bars(v) {
  const max = Math.max(...v.items.map(item => item.value), v.threshold ?? 0) * 1.1 || 1;
  const threshold = v.threshold === undefined ? '' : `<i class="threshold" style="left:${(v.threshold / max * 100).toFixed(2)}%"><b>${h(v.threshold_label ?? '')}</b></i>`;
  return `<div class="bars">${v.items.map(item => `<div class="bar ${item.tone ?? ''}"><span>${h(item.name)}</span><div class="track"><i style="width:${(item.value / max * 100).toFixed(2)}%"></i>${threshold}</div><em>${h(item.value)}${h(v.unit)}</em></div>`).join('')}</div>`;
}
function rowsTable(v) {
  const highlighted = new Set(v.highlight ?? []);
  return `<table class="vrows"><thead><tr>${v.columns.map(c => `<th>${h(c)}</th>`).join('')}</tr></thead><tbody>${v.rows.map((row, i) => `<tr class="${highlighted.has(i) ? 'hl' : ''}">${row.map(cell => `<td>${h(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
export function chart(v, size) {
  if (v.kind === 'sparklines') return sparklines(v, size);
  if (v.kind === 'matrix') return matrix(v);
  if (v.kind === 'bars') return bars(v);
  if (v.kind === 'rows') return rowsTable(v);
  throw new Error(`Unknown visual kind: ${v.kind}`);
}

function coverVisual(v) {
  if (v.kind === 'store_grid') {
    const pending = new Set(v.pending);
    const cells = Array.from({ length: v.displayed }, (_, i) => {
      const no = i + 1;
      return pending.has(no) ? `<div class="cell pending"><span class="no">${two(no)}</span><strong>${h(v.pending_label)}</strong></div>` : `<div class="cell done"><span class="no">${two(no)}</span></div>`;
    }).join('');
    const partial = v.displayed < v.total ? `<span class="gp-partial">${h(`${v.total}곳 가운데 ${v.displayed}곳 표시`)}</span>` : '';
    return `<div class="grid-panel"><div class="gp-head"><strong>${h(v.title)}</strong>${tag(v.example_label)}</div><div class="store-grid">${cells}</div><div class="gp-legend"><span><i class="sw done"></i>${h(v.done_label)} ${v.total - v.pending_count}${h(v.unit)}</span><span><i class="sw pending"></i>${h(v.pending_label)} ${v.pending_count}${h(v.unit)}</span>${partial}<span class="gp-note">${h(v.note)}</span></div></div>`;
  }
  return `<div class="grid-panel visual-${v.kind}"><div class="gp-head"><strong>${h(v.title)}</strong>${tag(v.example_label)}</div><div class="v-large">${chart(v, 'large')}</div><div class="gp-legend">${v.source ? `<span>${h(v.source)}</span>` : ''}${v.note ? `<span class="gp-note">${h(v.note)}</span>` : ''}</div></div>`;
}

function pages(ir) {
  const total = ir.pages.length;
  const fictional = ir.company.fictional_label ?? '';
  const top = page => `<header class="top"><span class="mark"><i></i>${h(ir.sender.product)}</span><span class="section">${h(page.section)}</span></header>`;
  // Fictional samples carry the label on the cover and every footer (charter 9.9).
  const foot = page => `<footer class="foot"><span>${h(page.footer)}${fictional ? ` · <b class="fict">${h(fictional)}</b>` : ''}</span><span>${two(page.number)} / ${two(total)}</span></footer>`;
  const brand = ir.company.brand_color ?? '#A7ADB0';
  const render = {
    cover: p => `<section class="page dark cover">${top(p)}
      <div class="badge"><i style="background:${h(brand)}"></i>${h(p.badge)}${fictional ? `<em class="fict">${h(fictional)}</em>` : ''}</div>
      ${headline(p)}<p class="lead">${h(p.support)}</p>${coverVisual(p.visual)}
      <ol class="toc">${p.toc.map(item => `<li><span>${h(item.n)}</span>${h(item.t)}</li>`).join('')}</ol>${foot(p)}</section>`,
    pain_scene: p => `<section class="page pain">${top(p)}${headline(p)}<p class="example-note">${h(p.example_note)}</p>
      <ol class="timeline">${p.timeline.map(item => `<li class="tl-item ${item.tone ?? ''}"><span class="tl-when">${h(item.when)}</span><span class="tl-dot"></span><div class="tl-card"><span class="tl-who">${h(item.who)}</span><p>${h(item.what)}</p>${item.dots ? `<div class="dots">${'<i></i>'.repeat(item.dots)}</div>` : ''}<div class="count"><span>${h(item.count_label)}</span><strong>${h(item.count)}<b>${h(item.unit)}</b></strong></div></div></li>`).join('')}</ol>
      <div class="block"><span class="kicker">${h(p.consequence_title)}</span><ol class="rows">${p.consequences.map((c, i) => `<li><span class="idx">${two(i + 1)}</span><div><strong>${h(c.title)}</strong><span>${h(c.detail)}</span></div></li>`).join('')}</ol></div>
      <div class="cause"><div><span class="kicker">${h(p.cause_title)}</span><p>${h(p.cause)}</p></div><div class="places">${p.cause_places.map(x => `<div><span>${h(x.label)}</span><strong>${h(x.place)}</strong></div>`).join('')}</div></div>${foot(p)}</section>`,
    workflow_change: p => {
      const lane = (label, steps, kind) => `<div class="lane ${kind}"><span class="lane-label">${h(label)}</span><ol>${steps.map((step, i) => `<li><span class="step-no">${i + 1}</span><span>${h(step)}</span></li>`).join('')}</ol></div>`;
      const s = p.screen;
      return `<section class="page workflow">${top(p)}${headline(p)}<div class="compare">${lane(p.before_label, p.before, 'before')}${lane(p.after_label, p.after, 'after')}</div>
        <div class="screen"><div class="app-bar"><span class="mark"><i></i>${h(ir.sender.product)}</span><span class="ctx">${h(s.context)}</span>${tag(p.example_label)}</div>
        <div class="app-body"><div class="app-head"><div><strong>${h(s.title)}</strong><span>${h(s.subtitle)}</span></div><span class="fresh">${h(s.freshness)}</span></div>
        <div class="rail">${s.stats.map(x => `<div class="stat ${x.tone ?? ''}"><span>${h(x.label)}${x.chip ? `<em class="chip">${h(x.chip)}</em>` : ''}</span><strong>${h(x.value)}</strong></div>`).join('')}</div>
        <table class="list"><thead><tr>${s.columns.map(c => `<th>${h(c)}</th>`).join('')}</tr></thead><tbody>${s.rows.map(r => `<tr><td>${h(r.label)}</td><td><span class="status">${h(r.state)}</span></td><td>${h(r.next)}</td></tr>`).join('')}</tbody></table>
        <p class="screen-note">${h(s.note)}</p><div class="app-action"><span class="evidence">${h(s.evidence)}</span><span class="btn">${h(s.action)}</span></div></div></div>
        <div class="roles">${p.roles.map(r => `<div><span>${h(r.role)}</span><p>${h(r.change)}</p></div>`).join('')}</div>${foot(p)}</section>`;
    },
    more_solutions: p => {
      const card = c => `<article class="sol"><span class="area">${h(c.area)}</span><h2>${h(c.title)}</h2>
        <div class="mini v-small"><div class="mini-head"><span>${h(c.mini.title)}</span>${tag(c.mini.example_label)}</div>${chart(c.mini, 'small')}${c.mini.source ? `<p class="mini-source">${h(c.mini.source)}</p>` : ''}</div>
        <dl><dt>${h(p.row_labels.scene)}</dt><dd>${h(c.scene)}</dd><dt>${h(p.row_labels.change)}</dt><dd>${h(c.change)}</dd><dt>${h(p.row_labels.result)}</dt><dd class="result">${h(c.result)}</dd></dl></article>`;
      const head = `<span class="corner"></span>${p.loop.map((step, i) => `<span class="hd"><b>${two(i + 1)}</b>${h(step)}</span>`).join('')}`;
      const rows = p.loop_rows.map(row => `<span class="rl ${row.hero ? 'hero' : ''}">${h(row.name)}</span>${row.cells.map(cell => `<span class="c ${row.hero ? 'hero' : ''}">${h(cell)}</span>`).join('')}`).join('');
      return `<section class="page solutions">${top(p)}${headline(p)}<div class="sols">${p.cards.map(card).join('')}</div><div class="loop"><p class="loop-title">${h(p.loop_label)}</p><div class="loop-grid">${head}${rows}</div></div>${foot(p)}</section>`;
    },
    results: p => {
      const weeks = p.timeline.reduce((sum, t) => sum + t.weeks, 0);
      return `<section class="page results">${top(p)}${headline(p)}
        <div class="plan"><div class="pb">${p.timeline.map((t, i) => `<div class="${i === 0 ? 'base' : 'run'}" style="flex:${t.weeks}"><span>${h(t.name)}</span><b>${h(t.duration)}</b></div>`).join('')}</div>
        <div class="weeks" style="grid-template-columns:repeat(${weeks},1fr)">${Array.from({ length: weeks }, (_, i) => `<span>${i + 1}${h(p.week_label)}</span>`).join('')}</div>
        <div class="pb-notes">${p.timeline.map(t => `<span style="flex:${t.weeks}">${h(t.note)}</span>`).join('')}</div></div>
        <ol class="metrics">${p.metrics.map((m, i) => `<li class="metric"><span class="num">${two(i + 1)}</span><div><strong>${h(m.title)}</strong><span class="label">${h(p.metric_labels.how)}</span><p>${h(m.how)}</p></div><div class="rec"><span>${h(p.metric_labels.record)}</span><b>${h(m.record)}</b></div></li>`).join('')}</ol>
        <p class="note">${h(p.baseline)}</p>
        <div class="report"><div class="report-head"><span class="kicker">${h(p.report.title)}</span>${tag(p.report.tag)}</div><table><thead><tr>${p.report.columns.map(c => `<th>${h(c)}</th>`).join('')}</tr></thead><tbody>${p.metrics.map(m => `<tr><td>${h(m.title)}</td>${p.report.columns.slice(1).map(() => `<td class="empty">${h(p.report.placeholder)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${foot(p)}</section>`;
    },
    pilot_start: p => `<section class="page dark pilot">${top(p)}${headline(p)}
      <div class="scope">${p.scope.map(x => `<div><span>${h(x.label)}</span><strong>${h(x.value)}</strong></div>`).join('')}</div>
      <div class="phase-bar">${p.phases.map(x => `<div style="flex:${x.weight}">${h(x.name)} ${h(x.duration)}</div>`).join('')}</div>
      <div class="phase-cols">${p.phases.map(x => `<div><h3>${h(x.name)}<span>${h(x.duration)}</span></h3><ul>${x.items.map(item => `<li>${h(item)}</li>`).join('')}</ul></div>`).join('')}</div>
      <div class="faq"><span class="kicker">${h(p.faq_title)}</span><div class="faq-grid">${p.faq.map(x => `<div><strong>${h(x.q)}</strong><p>${h(x.a)}</p></div>`).join('')}</div></div>
      <div class="cta"><div><strong>${p.cta.map(h).join('<br>')}</strong><p>${h(p.cta_support)}</p><div class="demo"><span>${h(p.demo_label)}</span><b>${h(p.demo_link)}</b></div></div><div class="qr">${h(p.qr_label)}</div></div>${foot(p)}</section>`,
  };
  return ir.pages.map(page => render[page.archetype](page)).join('');
}

export function tokensCss(t) {
  return `:root{--canvas:${t.canvas};--panel:${t.panel};--inverse:${t.inverse};--text:${t.text};--text2:${t.text_secondary};--line:rgba(30,33,36,.14);--line2:rgba(30,33,36,.28);--action:${t.action};--action-tint:${t.action_tint};--warning:${t.warning};--warning-tint:${t.warning_tint};--inv-text:${t.inverse_text};--inv-text2:${t.inverse_text_secondary};--inv-line:rgba(243,243,243,.16);--inv-panel:${t.inverse_panel};--action-dark:${t.action_on_dark};--warning-dark:${t.warning_on_dark}}`;
}

// Page styles from the reviewed concept, plus the chart kinds added for other cards.
export const pageStyle = `
  *{box-sizing:border-box}html,body{margin:0;padding:0}
  body{background:#D6D6D6;color:var(--text);font-family:var(--font),'Noto Sans KR','Apple SD Gothic Neo',sans-serif;font-variant-numeric:tabular-nums;word-break:keep-all;overflow-wrap:break-word;-webkit-font-smoothing:antialiased}
  h1,h2,h3,p,ol,ul,dl,dd{margin:0;padding:0}ol,ul{list-style:none}
  .page{position:relative;width:1080px;height:1440px;overflow:hidden;padding:60px 72px 0;background:var(--canvas);break-after:page;page-break-after:always}
  .page:last-child{break-after:auto;page-break-after:auto}
  .dark{background:var(--inverse);color:var(--inv-text)}
  .top{display:flex;justify-content:space-between;align-items:center;padding-bottom:18px;border-bottom:1px solid var(--line);font-size:18px}
  .dark .top{border-color:var(--inv-line)}
  .mark{display:inline-flex;align-items:center;gap:10px;font-size:20px;font-weight:700;letter-spacing:-.01em;white-space:nowrap}
  .mark i{display:inline-block;width:14px;height:14px;background:var(--action)}
  .dark .mark i{background:var(--action-dark)}
  .section{color:var(--text2);font-weight:500;white-space:nowrap}.dark .section{color:var(--inv-text2)}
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

  .badge{display:inline-flex;align-items:center;gap:12px;margin-top:84px;padding:10px 16px;border:1px solid var(--inv-line);border-radius:2px;font-size:19px;font-weight:600;white-space:nowrap}
  .badge i{display:inline-block;width:16px;height:16px}
  .cover h1{margin-top:32px;font-size:64px}
  .lead{margin-top:26px;font-size:23px;line-height:1.55;color:var(--inv-text2);max-width:820px}
  .grid-panel{margin-top:60px;padding:26px 26px 22px;background:var(--inv-panel);border:1px solid var(--inv-line);border-radius:4px}
  .badge .fict{font-style:normal;margin-left:6px;padding:2px 8px;border:1px solid var(--warning-dark);border-radius:2px;color:var(--warning-dark);font-size:15px;font-weight:650}
  .foot .fict{font-weight:650;color:var(--warning)}.dark .foot .fict{color:var(--warning-dark)}
  .gp-head{display:flex;justify-content:space-between;align-items:center;gap:16px}.gp-head strong{font-size:21px;font-weight:620}
  .store-grid{display:grid;grid-template-columns:repeat(8,1fr);gap:8px;margin-top:18px}
  .cell{height:92px;border-radius:2px;padding:8px 10px;display:flex;flex-direction:column;justify-content:space-between}
  .cell.done{background:var(--action)}.cell .no{font-size:14px;font-weight:600;color:rgba(255,255,255,.6)}
  .cell.pending{background:var(--warning);color:#fff}.cell.pending .no{color:rgba(255,255,255,.8)}
  .cell.pending strong{font-size:17px;font-weight:700;line-height:1.1}
  .gp-legend{display:flex;gap:26px;align-items:center;margin-top:18px;font-size:18px;color:var(--inv-text2)}
  .gp-legend span{display:inline-flex;align-items:center;gap:8px}
  .sw{display:inline-block;width:14px;height:14px;border-radius:2px}.sw.done{background:var(--action);outline:1px solid rgba(255,255,255,.25)}.sw.pending{background:var(--warning)}
  .gp-note{margin-left:auto;font-weight:650;color:var(--warning-dark)}
  .gp-partial{font-size:15px}
  .toc{display:grid;grid-template-columns:repeat(5,1fr);margin-top:56px;border-top:1px solid var(--inv-line)}
  .toc li{padding:14px 16px 0 0;font-size:17px;line-height:1.4;color:var(--inv-text2)}
  .toc li span{display:block;font-size:15px;font-weight:700;color:var(--inv-text);margin-bottom:4px}

  .v-large{margin-top:18px;--mx-label:120px;--mx-flag:140px}
  .v-small{--mx-label:78px;--mx-flag:92px}
  .sparks{display:flex;flex-direction:column}
  .spark{display:grid;grid-template-columns:62px 1fr 44px;align-items:center;gap:10px;height:32px;font-size:14px;color:var(--text2)}
  .spark svg{width:100%;height:28px}.spark polyline{fill:none;stroke:#A2A5A7;stroke-width:2.2;vector-effect:non-scaling-stroke}
  .spark.warning span{color:var(--warning);font-weight:700}.spark.warning polyline{stroke:var(--warning);stroke-width:2.6}
  .spark em{font-style:normal;font-size:14px;text-align:right;color:var(--text2);font-weight:600}.spark.warning em{color:var(--warning);font-weight:700}
  .v-large .spark{grid-template-columns:110px 1fr 70px;height:52px;font-size:19px;color:var(--inv-text2)}
  .v-large .spark svg{height:40px}.v-large .spark polyline{stroke:#6F767A;stroke-width:3}
  .v-large .spark.warning span,.v-large .spark.warning em{color:var(--warning-dark)}.v-large .spark.warning polyline{stroke:var(--warning-dark);stroke-width:3.4}
  .v-large .spark em{font-size:19px;color:var(--inv-text2)}
  .mx-row{display:grid;align-items:center;height:32px;font-size:14px;color:var(--text2)}
  .mx-row.head{height:22px;font-size:12px;font-weight:650}.mx-row.head span{text-align:center}
  .mx-row > span{display:flex;justify-content:center}.mx-row .mx-label{justify-content:flex-start}
  .mx-row i{display:block;width:12px;height:12px;border-radius:1px;background:#A2A5A7}
  .mx-row.hl{background:var(--warning-tint)}.mx-row.hl .mx-label{color:var(--warning);font-weight:700;padding-left:6px}.mx-row.hl i{background:var(--warning)}
  .mx-row em{font-style:normal;font-size:13px;font-weight:700;color:var(--warning);text-align:right;padding-right:6px}
  .v-large .mx-row{height:48px;font-size:19px;color:var(--inv-text2)}.v-large .mx-row.head{height:30px;font-size:16px}
  .v-large .mx-row i{width:16px;height:16px;background:#6F767A}
  .v-large .mx-row.hl{background:rgba(227,154,107,.14)}.v-large .mx-row.hl .mx-label,.v-large .mx-row.hl em{color:var(--warning-dark)}.v-large .mx-row.hl i{background:var(--warning-dark)}
  .v-large .mx-row em{font-size:17px}
  .bars{display:flex;flex-direction:column;gap:6px}
  .bar{display:grid;grid-template-columns:62px 1fr 48px;align-items:center;gap:10px;height:24px;font-size:14px;color:var(--text2)}
  .bar .track{position:relative;height:12px;background:rgba(30,33,36,.06);border-radius:1px}
  .bar .track > i{display:block;height:100%;background:#A2A5A7;border-radius:1px}
  .bar.warning span,.bar.warning em{color:var(--warning);font-weight:700}.bar.warning .track > i{background:var(--warning)}
  .bar em{font-style:normal;text-align:right;font-weight:600}
  .threshold{position:absolute;top:-4px;bottom:-4px;width:0;border-left:2px dashed var(--text2)}
  .threshold b{display:none}
  .bar:first-child .threshold b{display:block;position:absolute;top:-22px;left:4px;font-size:12px;font-weight:650;white-space:nowrap}
  .v-large .bars{gap:10px;margin-top:6px}
  .v-large .bar{grid-template-columns:110px 1fr 84px;height:40px;font-size:19px;color:var(--inv-text2)}
  .v-large .bar .track{height:22px;background:rgba(243,243,243,.08)}
  .v-large .bar .track > i{background:#6F767A}
  .v-large .bar.warning span,.v-large .bar.warning em{color:var(--warning-dark)}.v-large .bar.warning .track > i{background:var(--warning-dark)}
  .v-large .threshold{border-left-color:var(--inv-text2)}
  .v-large .bar:first-child .threshold b{top:-26px;font-size:15px;color:var(--inv-text2)}
  .v-large .bars{padding-top:22px}
  .vrows{width:100%;border-collapse:collapse;font-size:14px;color:var(--text2)}
  .vrows th{text-align:left;font-size:12px;font-weight:650;padding:4px 0;border-bottom:1px solid var(--line)}
  .vrows td{padding:7px 0;border-bottom:1px solid var(--line)}
  .vrows td:first-child{font-weight:650;color:var(--text)}
  .vrows tr.hl td{color:var(--warning);font-weight:650}
  .v-large .vrows{font-size:19px;color:var(--inv-text2)}
  .v-large .vrows th{font-size:15px;padding:8px 0;border-color:rgba(243,243,243,.28)}
  .v-large .vrows td{padding:15px 0;border-color:var(--inv-line)}
  .v-large .vrows td:first-child{color:var(--inv-text)}
  .v-large .vrows tr.hl td{color:var(--warning-dark)}

  .example-note{margin-top:44px;font-size:18px;font-weight:600;color:var(--text2)}
  .timeline{position:relative;display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:18px}
  .timeline:before{content:'';position:absolute;left:0;right:0;top:48px;height:1px;background:var(--line2)}
  .tl-item{display:flex;flex-direction:column}
  .tl-when{font-size:24px;font-weight:650;letter-spacing:-.01em;line-height:1.3;white-space:nowrap}
  .tl-dot{position:relative;z-index:1;width:12px;height:12px;background:var(--text);margin:11px 0 18px}
  .tl-item.warning .tl-dot{background:var(--warning)}
  .tl-card{flex:1;display:flex;flex-direction:column;background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:20px 22px 18px}
  .tl-item.warning .tl-card{border-color:var(--warning);box-shadow:inset 0 3px 0 var(--warning)}
  .tl-who{font-size:16px;font-weight:650;color:var(--text2)}
  .tl-card p{margin-top:8px;font-size:20px;line-height:1.5}
  .dots{display:grid;grid-template-columns:repeat(16,11px);gap:4px;margin-top:14px}
  .dots i{display:block;width:11px;height:11px;border-radius:1px;background:#BFC2C4}
  .count{margin-top:auto;padding-top:14px;display:flex;justify-content:space-between;align-items:flex-end;gap:8px;border-top:1px solid var(--line)}
  .count span{font-size:15px;font-weight:600;color:var(--text2);padding-bottom:6px}
  .count strong{font-size:48px;font-weight:650;letter-spacing:-.03em;line-height:1;white-space:nowrap}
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
  .places div{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:10px 0;border-bottom:1px solid var(--inv-line)}
  .places div:first-child{border-top:1px solid var(--inv-line)}
  .places span{font-size:16px;color:var(--inv-text2);white-space:nowrap}.places strong{font-size:20px;font-weight:620;text-align:right}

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
  .app-bar .ctx{color:var(--inv-text2);white-space:nowrap}.app-bar .tag{margin-left:auto;border-color:var(--inv-line);color:var(--inv-text2)}
  .app-body{padding:22px 26px 22px}
  .app-head{display:flex;justify-content:space-between;align-items:flex-end;gap:20px}
  .app-head strong{display:block;font-size:28px;font-weight:650;letter-spacing:-.02em}
  .app-head span{display:block;margin-top:4px;font-size:16px;color:var(--text2)}
  .fresh{font-size:14px;color:var(--text2);white-space:nowrap}
  .rail{display:grid;grid-template-columns:repeat(3,1fr);margin-top:18px;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
  .stat{padding:12px 18px 12px 0;display:flex;flex-direction:column;gap:2px}
  .stat + .stat{padding-left:18px;border-left:1px solid var(--line)}
  .stat span{display:flex;align-items:center;gap:8px;font-size:15px;color:var(--text2);white-space:nowrap}
  .stat strong{font-size:38px;font-weight:650;letter-spacing:-.02em;line-height:1.15;white-space:nowrap}
  .stat.warning strong{color:var(--warning)}
  .chip{font-style:normal;font-size:13px;font-weight:700;padding:2px 8px;border-radius:999px;background:var(--warning-tint);color:var(--warning)}
  .list{width:100%;border-collapse:collapse;margin-top:10px;font-size:17px}
  .list th{text-align:left;font-size:14px;font-weight:600;color:var(--text2);padding:8px 0;border-bottom:1px solid var(--line)}
  .list td{padding:15px 0;border-bottom:1px solid var(--line)}
  .list td:first-child{font-weight:650;width:22%}.list td:nth-child(2){width:32%}
  .status{display:inline-flex;align-items:center;gap:7px;color:var(--warning);font-weight:620}
  .status:before{content:'';flex:0 0 auto;width:8px;height:8px;background:var(--warning);border-radius:1px}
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
  .mini-head{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:14px;font-weight:650;color:var(--text2);margin-bottom:6px}
  .mini .tag{font-size:12px;padding:1px 6px}
  .mini-source{margin-top:6px;font-size:13px;color:var(--text2);text-align:right}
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
  .weeks{display:grid;margin-top:6px;font-size:13px;color:var(--text2)}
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
  .faq{margin-top:40px}
  .faq-grid{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-top:12px;padding-top:14px;border-top:1px solid var(--inv-line)}
  .faq strong{display:block;font-size:19px;font-weight:650;line-height:1.4}
  .faq p{margin-top:6px;font-size:17px;line-height:1.55;color:var(--inv-text2)}
  .cta{margin-top:40px;display:grid;grid-template-columns:1fr 150px;gap:28px;align-items:center;background:var(--panel);color:var(--text);border-radius:4px;padding:28px 28px 26px}
  .cta strong{display:block;font-size:29px;line-height:1.38;font-weight:650;letter-spacing:-.025em}
  .cta p{margin-top:10px;font-size:18px;color:var(--text2)}
  .demo{display:flex;align-items:center;gap:10px;margin-top:16px;font-size:17px}
  .demo span{padding:3px 8px;background:var(--action-tint);color:var(--action);font-weight:700;border-radius:2px;font-size:14px;white-space:nowrap}
  .demo b{color:var(--action);font-weight:650;overflow-wrap:anywhere}
  .qr{width:150px;height:150px;border:1px dashed var(--line2);display:grid;place-items:center;font-size:14px;color:var(--text2);text-align:center}
  @page{size:1080px 1440px;margin:0}
  @media print{body{background:#fff}}
`;

export function bookletHtml(ir, { font, tokens }) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${h(ir.company.name)} 제안서</title><style>${font.css}\n${tokensCss(tokens)}:root{--font:'${font.family}'}\n${pageStyle}</style></head><body>${pages(ir)}</body></html>`;
}

// Runs in the page. Single-line elements that overflow are clipped text in the PDF.
function layoutProblems(sections) {
  return sections.flatMap((section, index) => {
    const found = [];
    const pageRect = section.getBoundingClientRect();
    const footTop = section.querySelector('.foot').getBoundingClientRect().top;
    const name = el => `${el.tagName.toLowerCase()}${[...el.classList].map(c => '.' + c).join('')}`;
    for (const el of section.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      if (r.left < pageRect.left - 1 || r.right > pageRect.right + 1 || r.top < pageRect.top - 1 || r.bottom > pageRect.bottom + 1) found.push({ page: index + 1, issue: 'outside_page', element: name(el) });
      if (!el.closest('.foot') && r.bottom > footTop - 12) found.push({ page: index + 1, issue: 'overlaps_footer', element: name(el), bottom: Math.round(r.bottom - pageRect.top), footer_top: Math.round(footTop - pageRect.top) });
      if (getComputedStyle(el).whiteSpace === 'nowrap' && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && !el.matches('h1 .line')) found.push({ page: index + 1, issue: 'text_clipped', element: name(el), text: el.textContent.slice(0, 60) });
    }
    for (const line of section.querySelectorAll('h1 .line')) if (line.scrollWidth > line.parentElement.clientWidth + 1) found.push({ page: index + 1, issue: 'headline_too_wide', text: line.textContent });
    if (section.scrollHeight > section.clientHeight + 1) found.push({ page: index + 1, issue: 'page_scroll_overflow' });
    return found;
  });
}

// Short repair instructions the booklet-build Skill can act on.
export function repairInstructions(problems) {
  const byIssue = {
    headline_too_wide: problem => `${problem.page}쪽 제목 줄이 넘칩니다: '${problem.text}'. 줄바꿈 위치를 바꾸세요.`,
    overlaps_footer: problem => `${problem.page}쪽 본문이 바닥글과 겹칩니다(${problem.element}). 장면 조정 문장을 줄이거나 카드 문구 수정을 요청하세요.`,
    outside_page: problem => `${problem.page}쪽 요소가 쪽 밖으로 나갑니다(${problem.element}).`,
    text_clipped: problem => `${problem.page}쪽 한 줄 문구가 잘립니다: '${problem.text}'.`,
    page_scroll_overflow: problem => `${problem.page}쪽 내용이 쪽 높이를 넘습니다.`,
    font_not_loaded: problem => `글꼴을 불러오지 못했습니다(${problem.font}).`,
  };
  return [...new Set(problems.map(problem => (byIssue[problem.issue] ?? (p => `${p.page}쪽 ${p.issue}`))(problem)))];
}

async function launch(executablePath) {
  const { chromium } = await import('playwright');
  const executable = executablePath || process.env.CAL_BROWSER_EXECUTABLE;
  return chromium.launch({ headless: true, ...(executable ? { executablePath: executable } : {}) });
}

// Renders any document built from `.page` sections: HTML, one PNG per page, a PDF and
// an overview sheet, plus the layout checks. Booklets and catalogues share it.
export async function renderDocument({ html, expectedPages, outputDir, name, kinds, browserExecutable, overview = true, fontFamily, pageSize = { width: 1080, height: 1440 } }) {
  await fs.mkdir(outputDir, { recursive: true });
  const files = [];
  const write = async (file, kind, mime, body) => { const full = path.join(outputDir, file); await fs.writeFile(full, body); files.push({ name: file, kind, mime, path: full, sha256: sha256(body) }); };
  await write(`${name}.html`, kinds.html, 'text/html; charset=utf-8', html);
  const browser = await launch(browserExecutable);
  let problems = [], layout = [];
  try {
    const page = await browser.newPage({ viewport: { width: pageSize.width, height: pageSize.height }, deviceScaleFactor: 1 });
    await page.goto(pathToFileURL(path.join(outputDir, `${name}.html`)).href);
    await page.evaluate(() => document.fonts.ready);
    const fontLoaded = await page.evaluate(family => document.fonts.check(`600 62px "${family}"`, '가'), fontFamily);
    if (!fontLoaded) problems.push({ page: 0, issue: 'font_not_loaded', font: fontFamily });
    const count = await page.locator('.page').count();
    if (count !== expectedPages) throw new Error(`Expected ${expectedPages} pages, rendered ${count}`);
    problems = problems.concat(await page.locator('.page').evaluateAll(layoutProblems));
    layout = await page.locator('.page').evaluateAll(nodes => nodes.map((section, index) => {
      const top = section.getBoundingClientRect().top;
      const footTop = section.querySelector('.foot').getBoundingClientRect().top - top;
      const bottoms = [...section.children].filter(el => !el.classList.contains('foot')).map(el => el.getBoundingClientRect().bottom - top);
      return { page: index + 1, content_bottom: Math.round(Math.max(...bottoms)), footer_top: Math.round(footTop) };
    }));
    for (let index = 0; index < count; index++) await write(`${name}-page-${two(index + 1)}.png`, kinds.page, 'image/png', await page.locator('.page').nth(index).screenshot());
    await write(`${name}.pdf`, kinds.pdf, 'application/pdf', await page.pdf({ width: `${pageSize.width}px`, height: `${pageSize.height}px`, printBackground: true, preferCSSPageSize: true }));
    if (overview) {
      const sheet = await browser.newPage({ viewport: { width: 1192, height: 1100 }, deviceScaleFactor: 1 });
      const images = [];
      for (const file of files.filter(item => item.kind === kinds.page)) images.push(`<img style="width:360px;height:${360 * pageSize.height / pageSize.width}px;display:block" src="data:image/png;base64,${(await fs.readFile(file.path)).toString('base64')}">`);
      await sheet.setContent(`<body style="margin:0;background:#D6D6D6"><div style="display:grid;grid-template-columns:repeat(3,360px);gap:24px;padding:32px">${images.join('')}</div></body>`, { waitUntil: 'load' });
      await write(`${name}-overview.png`, kinds.overview, 'image/png', await sheet.screenshot({ fullPage: true }));
    }
  } finally {
    await browser.close();
  }
  const pdf = files.find(file => file.kind === kinds.pdf);
  const pdfPages = pdf ? ((await fs.readFile(pdf.path)).toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length : 0;
  if (pdfPages !== expectedPages) problems.push({ page: 0, issue: 'pdf_page_count', pages: pdfPages });
  return { files, problems, layout, pdfPages };
}

// Writes <name>.html, <name>.pdf, <name>-page-0N.png and <name>-overview.png.
export async function renderBooklet({ ir, outputDir, tokens, browserExecutable, name = 'booklet', overview = true }) {
  const font = await bookletFont();
  const html = bookletHtml(ir, { font, tokens });
  const kinds = { html: 'booklet_html', page: 'booklet_page', pdf: 'booklet_pdf', overview: 'booklet_overview' };
  const { files, problems, layout, pdfPages } = await renderDocument({ html, expectedPages: ir.pages.length, outputDir, name, kinds, browserExecutable, overview, fontFamily: font.family });
  const result = { passed: problems.length === 0, problems, instructions: repairInstructions(problems), layout, pdf_pages: pdfPages, font: { family: font.family, source: font.source, sha256: font.sha256 } };
  await fs.writeFile(path.join(outputDir, `${name}-layout.json`), JSON.stringify(result, null, 2));
  return { files, layout: result, html };
}
