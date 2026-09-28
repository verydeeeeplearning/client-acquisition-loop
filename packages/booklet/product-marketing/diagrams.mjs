const COLORS = {
  paper: '#FFFFFF',
  ink: '#1E2124',
  green: '#2B5945',
  muted: '#636363',
  partial: '#A24F32',
};

const escapeXml = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[character]);
const number = value => Number(value.toFixed(3));
const label = (x, y, value, size, weight = 500, fill = COLORS.ink) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="middle">${escapeXml(value)}</text>`;

export function flywheelSvg({ fontCss = '' } = {}) {
  const cx = 300;
  const cy = 225;
  const radius = 172;
  const hubRadius = 78;
  const stations = [
    { name: '업무 기록', status: '현재 기능', x: 216, y: 20, w: 168, h: 64, tx: 300, ty: 46, color: COLORS.green },
    { name: '감지·해석', status: '현재 규칙', x: 388, y: 110, w: 172, h: 60, tx: 476, ty: 136 },
    { name: '개선 계획', status: '일부 구현', x: 388, y: 282, w: 172, h: 60, tx: 476, ty: 308, color: COLORS.partial },
    { name: '허용된 처리', status: '일부 구현 · 승인 범위', x: 200, y: 368, w: 200, h: 64, tx: 300, ty: 394, color: COLORS.partial },
    { name: '결과 평가', status: '일부 구현', x: 40, y: 282, w: 172, h: 60, tx: 124, ty: 308 },
    { name: '다음 개선', status: '연결 개발 중', x: 40, y: 110, w: 172, h: 60, tx: 124, ty: 136 },
  ].map((station, index) => ({ ...station, angle: -Math.PI / 2 + index * Math.PI / 3 }));

  const point = angle => [number(cx + radius * Math.cos(angle)), number(cy + radius * Math.sin(angle))];
  // Text stations interrupt one shared circle without adding visible node boxes.
  const circleIntersections = station => {
    const angles = [];
    for (const x of [station.x, station.x + station.w]) {
      const dy = Math.sqrt(radius ** 2 - (x - cx) ** 2);
      for (const y of [cy - dy, cy + dy]) {
        if (Number.isFinite(y) && y >= station.y && y <= station.y + station.h) angles.push(Math.atan2(y - cy, x - cx));
      }
    }
    for (const y of [station.y, station.y + station.h]) {
      const dx = Math.sqrt(radius ** 2 - (y - cy) ** 2);
      for (const x of [cx - dx, cx + dx]) {
        if (Number.isFinite(x) && x >= station.x && x <= station.x + station.w) angles.push(Math.atan2(y - cy, x - cx));
      }
    }
    const offsets = angles.map(angle => Math.atan2(Math.sin(angle - station.angle), Math.cos(angle - station.angle))).sort((a, b) => a - b);
    return { entry: station.angle + offsets[0], exit: station.angle + offsets.at(-1) };
  };

  const arcs = stations.map((station, index) => {
    const from = point(circleIntersections(station).exit);
    const to = point(circleIntersections(stations[(index + 1) % stations.length]).entry - 2 / radius);
    return `<path data-relationship="target" d="M ${from.join(' ')} A ${radius} ${radius} 0 0 1 ${to.join(' ')}" fill="none" stroke="${COLORS.muted}" stroke-width="2" stroke-dasharray="6 5" marker-end="url(#marketing-flywheel-arrow)"/>`;
  }).join('');

  const spokes = stations.map((station, index) => {
    const ux = Math.cos(station.angle);
    const uy = Math.sin(station.angle);
    const distance = Math.max(
      ux > 0.001 ? (station.x - cx) / ux : ux < -0.001 ? (station.x + station.w - cx) / ux : 0,
      uy > 0.001 ? (station.y - cy) / uy : uy < -0.001 ? (station.y + station.h - cy) / uy : 0,
    );
    const start = [number(cx + distance * ux), number(cy + distance * uy)];
    const end = [number(cx + (hubRadius + 7) * ux), number(cy + (hubRadius + 7) * uy)];
    const current = index === 0;
    return `<path data-relationship="${current ? 'available' : 'target'}" d="M ${start.join(' ')} L ${end.join(' ')}" fill="none" stroke="${current ? COLORS.green : COLORS.muted}" stroke-width="${current ? 2.4 : 1.4}" ${current ? '' : 'stroke-dasharray="4 4" opacity="0.55"'} marker-end="url(#marketing-flywheel-${current ? 'arrow-green' : 'arrow-soft'})"/>`;
  }).join('');

  const stationLabels = stations.map((station, index) =>
    `<g data-station="${index + 1}"><rect x="${station.x}" y="${station.y}" width="${station.w}" height="${station.h}" fill="${COLORS.paper}"/>${label(station.tx, station.ty, `${index + 1} ${station.name}`, 22, 650)}${label(station.tx, station.ty + 27, station.status, 18, 500, station.color ?? COLORS.muted)}</g>`,
  ).join('');

  return `<svg id="marketing-flywheel" xmlns="http://www.w3.org/2000/svg" width="600" height="450" viewBox="0 0 600 450" role="img" aria-labelledby="marketing-flywheel-title marketing-flywheel-desc">
<title id="marketing-flywheel-title">운영 기록을 중심으로 한 Agentic 운영 설계</title>
<desc id="marketing-flywheel-desc">업무 기록, 감지와 해석, 개선 계획, 허용된 처리, 결과 평가, 다음 개선을 잇는 설계이며, 현재 기록 기능은 실선으로, 개발 중인 단계 간 연결과 기록 환류는 점선으로 구분합니다.</desc>
<style>${String(fontCss).replace(/<\/style/gi, '<\\/style')}
#marketing-flywheel text { font-family: Pretendard, sans-serif; letter-spacing: 0; }
</style>
<defs>
<marker id="marketing-flywheel-arrow" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="8" refX="8" refY="4" orient="auto"><path d="M 0 0 L 9 4 L 0 8 Z" fill="${COLORS.muted}"/></marker>
<marker id="marketing-flywheel-arrow-green" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="8" refX="8" refY="4" orient="auto"><path d="M 0 0 L 9 4 L 0 8 Z" fill="${COLORS.green}"/></marker>
<marker id="marketing-flywheel-arrow-soft" markerUnits="userSpaceOnUse" markerWidth="7" markerHeight="6" refX="6" refY="3" orient="auto"><path d="M 0 0 L 7 3 L 0 6 Z" fill="${COLORS.muted}"/></marker>
</defs>
<rect width="600" height="450" fill="${COLORS.paper}"/>
${arcs}
${spokes}
<g data-connection-label="next-application"><rect x="96" y="49" width="100" height="28" fill="${COLORS.paper}"/>${label(146, 70, '다음 적용', 18, 500, COLORS.muted)}</g>
${stationLabels}
<circle cx="${cx}" cy="${cy}" r="${hubRadius}" fill="${COLORS.green}"/>
${label(cx, 222, '운영 기록', 27, 700, COLORS.paper)}
${label(cx, 251, '근거 · 판단 · 결과', 18, 400, COLORS.paper)}
</svg>`;
}
