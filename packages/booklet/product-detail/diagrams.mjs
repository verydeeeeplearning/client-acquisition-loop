import { h } from '../render.mjs';

const C = { ink: '#1E2124', muted: '#636363', line: '#B8C2BC', accent: '#2B5945', tint: '#E4ECE8', paper: '#FFFFFF', pale: '#F3F3F3', warning: '#B7642E' };
const text = (x, y, value, size = 16, weight = 600, anchor = 'middle', fill = C.ink) => `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="${fill}">${h(value)}</text>`;
const rect = (x,y,w,hh,fill=C.paper,stroke=C.line,dashed=false) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="4" fill="${fill}" stroke="${stroke}" ${dashed?'stroke-dasharray="5 4"':''}/>`;
const line = (d, dashed=false, arrow=true) => `<path d="${d}" fill="none" stroke="${C.muted}" stroke-width="1.3" ${dashed?'stroke-dasharray="5 4"':''} ${arrow?'marker-end="url(#arrow)"':''}/>`;
const node = (x,y,w,title,sub,{height=65,focal=false,dashed=false}={}) => rect(x,y,w,height,focal?C.tint:C.paper,focal?C.accent:C.line,dashed)+text(x+w/2,y+27,title,17,650)+text(x+w/2,y+49,sub,13,400,'middle',C.muted);
const svg = (width,height,title,body) => `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${h(title)}" viewBox="0 0 ${width} ${height}" style="font-family:Pretendard,sans-serif;letter-spacing:0"><title>${h(title)}</title><defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M1 1 L7 4 L1 7" fill="none" stroke="${C.muted}" stroke-width="1.2"/></marker></defs>${body}</svg>`;

function loop(d) {
  const cx=250, cy=213, r=156, w=138, hh=56;
  const stations=d.nodes.map((name,i)=>({name,angle:-Math.PI/2+i*Math.PI/3,x:cx+r*Math.cos(-Math.PI/2+i*Math.PI/3),y:cy+r*Math.sin(-Math.PI/2+i*Math.PI/3)}));
  // Find the entry and exit of one shared circle at each rectangular station.
  const intersections=s=>{
    const angles=[];
    for(const x of [s.x-w/2,s.x+w/2]) {
      const dy=Math.sqrt(r*r-(x-cx)**2);
      for(const y of [cy-dy,cy+dy]) if(Number.isFinite(y)&&y>=s.y-hh/2-0.01&&y<=s.y+hh/2+0.01) angles.push(Math.atan2(y-cy,x-cx));
    }
    for(const y of [s.y-hh/2,s.y+hh/2]) {
      const dx=Math.sqrt(r*r-(y-cy)**2);
      for(const x of [cx-dx,cx+dx]) if(Number.isFinite(x)&&x>=s.x-w/2-0.01&&x<=s.x+w/2+0.01) angles.push(Math.atan2(y-cy,x-cx));
    }
    const relative=angles.map(a=>Math.atan2(Math.sin(a-s.angle),Math.cos(a-s.angle))).sort((a,b)=>a-b);
    return {entry:s.angle+relative[0],exit:s.angle+relative.at(-1)};
  };
  const point=a=>[cx+r*Math.cos(a),cy+r*Math.sin(a)];
  let body='';
  stations.forEach((s,i)=>{
    const from=point(intersections(s).exit),to=point(intersections(stations[(i+1)%6]).entry-0.012);
    body+=line(`M${from[0]} ${from[1]} A${r} ${r} 0 0 1 ${to[0]} ${to[1]}`,i>=4);
  });
  body+=rect(160,173,180,80,C.pale)+text(cx,205,d.hub[0],21,700)+text(cx,233,d.hub[1],13,400);
  body+=line('M250 85 V167',true,false)+line('M250 341 V259',true,false);
  stations.forEach((s,i)=>{body+=rect(s.x-w/2,s.y-hh/2,w,hh,i===5?C.tint:C.paper,i===5?C.accent:C.line,i>=4)+text(s.x,s.y-1,`${i+1}  ${s.name}`,17,650)+text(s.x,s.y+19,d.details[i],12.7,400,'middle',i===5?C.accent:C.muted);});
  return svg(500,426,d.title,body);
}

function lanes(d, lifecycle=false) {
  const width=900, titleWidth=112, count=d.lanes[0].nodes.length, step=(width-titleWidth)/count;
  let body='';
  d.lanes.forEach((lane,r)=>{
    const y=18+r*90;
    body+=text(0,y+31,lane.title,15,650,'start');
    lane.nodes.forEach((name,i)=>{
      const x=titleWidth+i*step;
      body+=rect(x,y,step-30,58,i===1?C.tint:C.paper,i===1?C.accent:C.line);
      body+=text(x+(step-30)/2,y+35,name,17,650);
      if(i<count-1)body+=line(`M${x+step-30} ${y+29} H${x+step-6}`);
    });
    if(lifecycle)body+=text(width-17,y+79,r===0?'답변 전송은 사람':'현장 조치는 사람',13,400,'end',C.muted);
  });
  return svg(width,191,d.title,body);
}

export function renderDiagram(d) {
  if(!d)return '';
  if(d.type==='loop')return loop(d);
  if(d.type==='dataflow'||d.type==='lifecycle')return lanes(d,d.type==='lifecycle');
  if(d.type==='swimlane') {
    const xs=[126,322,518,714],ys=[26,26,121,26];
    let body=rect(0,8,900,87,C.pale,'none')+text(12,55,d.lanes[0],15,650,'start')+text(12,153,d.lanes[1],15,650,'start');
    body+=line('M0 105 H900',true,false);
    body+=line('M290 58 H316')+line('M486 58 H500 V154 H512')+line('M682 154 H698 V58 H708');
    d.nodes.forEach((name,i)=>{body+=node(xs[i],ys[i],164,name,d.details[i],{focal:i===2});});
    return svg(900,204,d.title,body);
  }
  if(d.type==='boundary') {
    let body=rect(100,25,365,142,C.tint,'none')+text(282,18,'제품의 준비 범위',15,650)+text(725,18,'사람의 결정·외부 행위',15,650);
    body+=line('M510 34 V174',true,false);
    d.lanes.forEach((lane,i)=>{const y=56+i*75;body+=text(0,y+20,lane.title,15,650,'start')+text(282,y+20,lane.inside,18,600)+text(722,y+20,lane.outside,17,500);body+=line(`M470 ${y+14} H556`,true);});
    return svg(900,188,d.title,body);
  }
  if(d.type==='timeline'||d.type==='adoption') {
    const width=900, step=width/d.nodes.length;
    let body=line(`M${step/2} 62 H${width-step/2}`,false,false);
    d.nodes.forEach((name,i)=>{
      const x=step*(i+.5),goal=d.last_is_goal&&i===d.nodes.length-1;
      body+=`<circle cx="${x}" cy="62" r="${i===2?7:5}" fill="${goal?C.paper:C.accent}" stroke="${C.accent}"/>`;
      body+=text(x,30,`${i+1}  ${name}`,19,650)+text(x,99,d.details[i],14,400);
      if(goal)body+=text(x,124,'설계 목표',12.7,600,'middle',C.accent);
    });
    return svg(width,134,d.title,body);
  }
  const width=900,step=300;
  let body='';
  d.nodes.forEach((name,i)=>{const x=i*step;body+=node(x+3,20,268,name,d.details[i],{height:75,focal:i===1});if(i<2){body+=line(`M${x+271} 57 H${x+295}`);if(d.handoffs)body+=text(x+282,121,d.handoffs[i],12.7,400);}});
  return svg(width,132,d.title,body);
}
