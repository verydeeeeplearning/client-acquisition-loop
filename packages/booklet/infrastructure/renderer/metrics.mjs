// Page measurements for the booklet checks: characters by layer, smallest font size, image area ratio, layout issues and mascot placement.
// Playwright serializes this function into the rendered page (page.evaluate), so it must not use anything from the module scope.
export function measurePages({ W, H, FOOTER_TOP }) {
  const STATUS_BG = ['rgb(219, 234, 254)', 'rgb(243, 244, 246)', 'rgb(254, 243, 199)', 'rgb(220, 252, 231)', 'rgb(254, 226, 226)', 'rgb(237, 233, 254)'];
  const result = [];
  for (const section of document.querySelectorAll('section.page')) {
    const pr = section.getBoundingClientRect();
    const n = Number(section.dataset.page);
    const chars = { copy: 0, chrome: 0, screen: 0, label: 0, placeholder: 0 };
    const minFont = {};
    const leaves = [];
    const issues = [];
    const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.textContent.replace(/\s+/g, '');
      if (!text) continue;
      const el = node.parentElement;
      if (el.closest('script,style,svg')) continue;
      const layer = el.closest('[data-layer]')?.dataset.layer ?? 'unlayered';
      chars[layer] = (chars[layer] ?? 0) + text.length;
      const cs = getComputedStyle(el);
      const scaleEl = el.closest('.phone');
      const scale = scaleEl ? (scaleEl.getBoundingClientRect().width / scaleEl.offsetWidth) : 1;
      const size = parseFloat(cs.fontSize) * scale;
      minFont[layer] = Math.min(minFont[layer] ?? Infinity, Math.round(size * 10) / 10);
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        const box = { x: r.left - pr.left, y: r.top - pr.top, w: r.width, h: r.height };
        leaves.push({ layer, el, box, text: node.textContent.trim().slice(0, 30) });
        if (box.x < -1 || box.y < -1 || box.x + box.w > W + 1 || box.y + box.h > H + 1) issues.push({ kind: 'outside_page', text: node.textContent.trim().slice(0, 30) });
        if (layer !== 'chrome' && box.y + box.h > FOOTER_TOP - 12) issues.push({ kind: 'overlaps_footer', text: node.textContent.trim().slice(0, 30), bottom: Math.round(box.y + box.h) });
      }
    }
    if (n === 1) minFont.descriptor = Number.parseFloat(getComputedStyle(section.querySelector('.lockup .desc')).fontSize);
    if (n === 3) minFont.guide_name = Number.parseFloat(getComputedStyle(section.querySelector('.guide .who')).fontSize);
    // A headline line must not wrap into 2 lines.
    for (const ln of section.querySelectorAll('.hl .ln')) if (ln.getClientRects().length > 1 || ln.scrollWidth > ln.parentElement.clientWidth + 1) issues.push({ kind: 'headline_too_wide', text: ln.textContent });
    // Phone screens use overflow:hidden, so overflowing content would be cut silently. Overflow is recorded as an issue.
    for (const box of section.querySelectorAll('.screen .body, .screen .msgs')) if (box.scrollHeight > box.clientHeight + 1) issues.push({ kind: 'screen_overflow', text: box.textContent.trim().slice(0, 30), over: box.scrollHeight - box.clientHeight });
    // Text overlap: text boxes of different elements must not overlap (phone screens are excluded).
    const outer = leaves.filter(l => l.layer !== 'screen');
    for (let i = 0; i < outer.length; i++) for (let j = i + 1; j < outer.length; j++) {
      const a = outer[i], b = outer[j];
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const ox = Math.min(a.box.x + a.box.w, b.box.x + b.box.w) - Math.max(a.box.x, b.box.x);
      const oy = Math.min(a.box.y + a.box.h, b.box.y + b.box.h) - Math.max(a.box.y, b.box.y);
      if (ox > 2 && oy > 2) issues.push({ kind: 'text_overlap', a: a.text, b: b.text });
    }
    // Step screen cards closer than 8px read as one card (customer review N8).
    const cards = [...section.querySelectorAll('.mock')].map(c => c.getBoundingClientRect());
    for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
      const ox = Math.min(cards[i].right, cards[j].right) - Math.max(cards[i].left, cards[j].left);
      const gap = Math.max(cards[i].top, cards[j].top) - Math.min(cards[i].bottom, cards[j].bottom);
      if (ox > 2 && gap < 8) issues.push({ kind: 'card_gap', gap: Math.round(gap) });
    }
    // Body copy must not cover an image area (labels and markers inside images are excluded).
    const visuals = [...section.querySelectorAll('.visual')].filter(v => !v.parentElement.closest('.visual'));
    for (const l of outer.filter(l => l.layer === 'copy')) {
      for (const v of visuals) {
        if (v.contains(l.el) || l.el.classList.contains('marker')) continue;
        const r = v.getBoundingClientRect();
        const vb = { x: r.left - pr.left, y: r.top - pr.top, w: r.width, h: r.height };
        const ox = Math.min(l.box.x + l.box.w, vb.x + vb.w) - Math.max(l.box.x, vb.x);
        const oy = Math.min(l.box.y + l.box.h, vb.y + vb.h) - Math.max(l.box.y, vb.y);
        if (ox > 2 && oy > 2) issues.push({ kind: 'copy_over_image', text: l.text });
      }
    }
    // Image area ratio: the area of the top-level image elements divided by the page area (overlaps are not subtracted).
    const visualArea = visuals.reduce((sum, v) => { const r = v.getBoundingClientRect(); return sum + r.width * r.height; }, 0);
    // Mascot placement: the background is read from the mascot element itself, then from its ancestors while it is transparent.
    const mascots = [...section.querySelectorAll('.mascot')].map(m => {
      let bgEl = m, bg = 'rgba(0, 0, 0, 0)';
      while (bgEl && (bg = getComputedStyle(bgEl).backgroundColor) === 'rgba(0, 0, 0, 0)') bgEl = bgEl.parentElement;
      return { asset: m.dataset.asset, in_screen: !!m.closest('.screen'), in_answer: !!m.closest('.qa'), status_bg: STATUS_BG.includes(bg) ? bg : null };
    });
    result.push({
      page: n,
      chars,
      min_font: minFont,
      image_ratio: Math.round((visualArea / (W * H)) * 100) / 100,
      mascots,
      labels: [...section.querySelectorAll('[data-layer="label"]')].map(e => e.textContent.trim()),
      // Every visible text fragment, for the renderer-fixed string check.
      texts: [...new Set(leaves.map(l => l.el).flatMap(el => [...el.childNodes].filter(c => c.nodeType === 3 && c.textContent.trim()).map(c => c.textContent.trim())))].map(text => ({ text })),
      has_screen: !!section.querySelector('[data-layer="screen"]'),
      has_scene: !!section.querySelector('.scene'),
      issues: issues.filter((x, i, all) => all.findIndex(y => JSON.stringify(y) === JSON.stringify(x)) === i),
    });
  }
  return result;
}
