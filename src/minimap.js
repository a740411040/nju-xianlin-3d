const $ = id => document.getElementById(id);
const SIDE=2130;
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function bake(data) {
  const c=document.createElement('canvas');
  c.width=c.height=2048;
  const ctx=c.getContext('2d');
  ctx.translate(1024,1024);
  ctx.scale(2048/SIDE,2048/SIDE);
  ctx.lineJoin='round';ctx.lineCap='round';
  ctx.fillStyle='#e6e3dc';ctx.fillRect(-1066,-1066,2132,2132);
  const trace=ring=>{if(ring.length<2)return;ctx.moveTo(...ring[0]);for(let i=1;i<ring.length;i++)ctx.lineTo(...ring[i]);};
  const area=(poly,fill,stroke)=>{
    ctx.beginPath();trace(poly.outer);ctx.closePath();
    for(const h of poly.inners||[]){trace(h);ctx.closePath();}
    ctx.fillStyle=fill;ctx.fill('evenodd');
    if(stroke){ctx.lineWidth=1.4;ctx.strokeStyle=stroke;ctx.stroke();}
  };
  area({outer:data.boundary},'#e0ebd8','#a3baa3');
  for(const g of data.greens)area(g,g.kind==='forest'?'#a7c597':'#c4dbb1');
  for(const p of data.pitches)area(p,'#b5ceb2','#f9faf4');
  for(const w of data.waters)area(w,'#84bdcd','#76afc4');
  for(const outline of [true,false]){
    ctx.strokeStyle=outline?'#c5c8bc':'#fffdf8';
    for(const r of data.roads) {
      ctx.lineWidth=Math.max(2.3,r.width)+(outline?1.4:0);
      ctx.beginPath();trace(r.pts);ctx.stroke();
    }
  }
  for(const b of data.buildings)area(b,b.category==='dorm'?'#c4af9c':'#c2bdba','#aaa5a1');
  for(const m of Object.values(data.landmarks)){
    if(!m.outerLocal||!Number.isFinite(m.rotY))continue;
    ctx.save();ctx.translate(m.cx,m.cz);ctx.rotate(-m.rotY);
    area({outer:m.outerLocal,inners:m.innersLocal},'#ab91a7','#8c738e');
    ctx.restore();
  }
  return c;
}
export function createMinimap({data, places, mobility, navigate, onToggle}){
  const shell=$('map-shell'),canvas=$('minimap'),ctx=canvas.getContext('2d');
  const map=bake(data);
  const pins=places.viewpoints.map(v=>places.places.get(v.id)).filter(m=>m.anchor)
    .map(m=>({p:places.destination(m),m}));
  let large=false,selection=null,tick=-Infinity,latest,view;
  function toggle(force) {
    large=force??!large;
    selection=null;
    shell.classList.toggle('large',large);
    $('app').classList.toggle('map-open',large);
    $('map-toggle').setAttribute('aria-label',large?'点选校园地图':'展开校园地图');
    $('btn-map-route').disabled=true;
    $('map-extras').firstElementChild.textContent='点选地图上的位置';
    onToggle(large);
    tick=-Infinity;
    if(latest) update(...latest);
  }
  $('map-close').onclick=()=>toggle(false);
  $('map-toggle').onclick=e=>{
    if(!large){toggle(true);return;}
    if(!view)return;
    const r=canvas.getBoundingClientRect();
    const x=(e.clientX-r.left)/r.width,z=(e.clientY-r.top)/r.height;
    const p=[(x-.5)*SIDE,(z-.5)*SIDE];
    const nearest=pins.reduce((a,b)=>distance(b.p,p)<distance(a.p,p)?b:a,pins[0]);
    const pinpoint=distance(nearest.p,p)<Math.min(94,24*SIDE/r.width);
    const point=pinpoint?nearest.p:mobility.snap(...p);
    selection=pinpoint?{name:nearest.m.short,point}:distance(point,p)<62?{name:'地图选点',point}:null;
    $('btn-map-route').disabled=!selection;
    $('map-extras').firstElementChild.textContent=selection?selection.name:'请选择校内可达地点';
    tick=-Infinity;update(...latest);
  };
  $('btn-map-route').onclick=()=>{
    if(!selection)return;
    const dest=selection;
    toggle(false);navigate(dest.point,dest.name);
  };
  function update(player,mode,nav){
    latest=[player,mode,nav];
    const now=performance.now();
    if(now-tick<(large?200:95)) return;
    tick=now;
    if((mode==='orbit'||mode==='inside')&&!large)return;
    const rect=canvas.getBoundingClientRect();
    if(!rect.width)return;
    const size=large?Math.ceil(rect.width*2):350;
    if(canvas.width!==size)canvas.width=canvas.height=size;
    const scale=large?SIDE:mode==='fly'?Math.max(340,player.y*2.6):mode==='bike'?316:212;
    const cx=large?0:player.x,cz=large?0:player.z;
    view={cx,cz,scale};
    const project=([x,z])=>[size*(.5+(x-cx)/scale),size*(.5+(z-cz)/scale)];
    const k=size/rect.width;
    ctx.fillStyle='#e4e0d8';ctx.fillRect(0,0,size,size);
    ctx.drawImage(map, (cx/SIDE+.5-scale/(2*SIDE))*map.width,(cz/SIDE+.5-scale/(2*SIDE))*map.height,
      scale/SIDE*map.width,scale/SIDE*map.height,0,0,size,size);
    ctx.lineJoin=ctx.lineCap='round';
    if(nav.points?.length){
      ctx.beginPath();nav.points.forEach((p,i)=>i?ctx.lineTo(...project(p)):ctx.moveTo(...project(p)));
      ctx.strokeStyle='#fff';ctx.lineWidth=6*k;ctx.stroke();
      ctx.strokeStyle='#068578';ctx.lineWidth=3.5*k;ctx.stroke();
    }
    let nearest=Infinity,name='仙林校区';
    const used=[];
    const dots=pins.map(pin=>project(pin.p));
    const atPlayer=project([player.x,player.z]);
    for(const {p,m} of pins) {
      const d=distance(p,[player.x,player.z]);
      if(d<nearest){nearest=d;name=m.short;}
      const [x,z]=project(p);
      if(x<0||x>size||z<0||z>size)continue;
      ctx.fillStyle='#76245f';ctx.strokeStyle='white';ctx.lineWidth=1.5*k;
      ctx.beginPath();ctx.arc(x,z,4*k,0,Math.PI*2);ctx.stroke();ctx.fill();
      if(!large && (Math.abs(x-size/2)<23*k&&Math.abs(z-size/2)<20*k))continue;
      ctx.font='600 '+Math.round((large?12:10)*k)+'px "Microsoft YaHei", sans-serif';
      ctx.textAlign='center';ctx.textBaseline='middle';
      const w=ctx.measureText(m.short).width*.5+3*k;
      const u=Math.max(w+2*k,Math.min(size-w-2*k,x));
      const v=[z-14*k,z+15*k].find(y=>y>8*k&&y<size-8*k
        &&!used.some(b=>Math.abs(y-b.v)<16*k&&Math.abs(u-b.u)<w+b.w)
        &&!dots.some(([dx,dy])=>Math.abs(dy-y)<11*k&&Math.abs(dx-u)<w+5*k)
        &&(Math.abs(atPlayer[0]-u)>w+9*k||Math.abs(atPlayer[1]-y)>16*k));
      if(v===undefined)continue;
      used.push({u,v,w});
      ctx.lineWidth=3*k;ctx.strokeStyle='#fffef5';ctx.strokeText(m.short,u,v);
      ctx.fillStyle='#3c2a3b';ctx.fillText(m.short,u,v);
    }
    $('location').textContent=nearest<150?name:'仙林校区';
    $('speed').textContent=mode==='bike'?Math.round((player.speed||0)*3.6)+' km/h':mode==='fly'?Math.round(player.y)+' m':'';
    const end=selection?.point || nav.end;
    if(end){
      const [x,z]=project(end);
      ctx.beginPath();ctx.arc(x,z,6*k,0,Math.PI*2);ctx.lineWidth=3*k;ctx.strokeStyle='#fff';ctx.stroke();ctx.fillStyle='#e26432';ctx.fill();
    }
    const [x,z]=project([player.x,player.z]);
    ctx.save();ctx.translate(x,z);ctx.rotate(player.yaw);ctx.scale(k,k);
    ctx.beginPath();ctx.moveTo(0,-11);ctx.lineTo(7.5,9);ctx.lineTo(0,6);ctx.lineTo(-7.5,9);ctx.closePath();
    ctx.strokeStyle='#fff';ctx.lineWidth=3.5;ctx.stroke();ctx.fillStyle='#114b9f';ctx.fill();
    ctx.restore();
  }
  return {update,toggle,get large(){return large;}};
}
