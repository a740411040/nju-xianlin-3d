import * as THREE from 'three';
import { sculptureApproach } from './sculptureView.js';
import { drawIcon } from './icons.js';

const $=id=>document.getElementById(id);
const V=THREE.Vector3;
const names={
  eryuan:'二源广场',ding:'南京大学鼎',duxia:'杜厦图书馆',jingwen:'敬文学生活动中心',fang:'方肇周体育馆',chuang:'《闯》雕塑',canteen456:'四五六食堂',
  adminNorth:'扬州楼',xingyun:'星云楼',xiangxuehai:'香雪海梅亭',westgate:'西校门',observatory:'左涤江天文台',
  swimming:'游泳馆',history:'校史馆',southgate:'南大门',
};
const aliases={eryuan:'二源望杜厦',ding:'小克鼎 青铜鼎 南大鼎 二源广场',duxia:'图书馆 duxia library',jingwen:'520广场 大活 敬文 生活动中心',
  fang:'火立方 体育馆',chuang:'闯的雕像 闯雕像 闯雕塑 闯哥 裸考门门过 门门过 门捷裂夫 考神 chuang',adminNorth:'行政北楼',canteen456:'456食堂 食堂 餐厅 伙食',southgate:'南门 仙林大道',westgate:'西门 中大门',weihua:'炜华运动场 足球场 操场',lake:'黎照湖 藜照湖 湖畔'};
const order=['overview','southgate','chuang','eryuan','ding','duxia','jingwen','lake','fang','canteen456','weihua','adminNorth','xingyun','xiangxuehai','observatory','westgate','history','swimming','meiling','nanyong'];
const clean=str=>String(str).toLowerCase().normalize('NFKC').replace(/[\s·、“”《》（）()/-]+/g,'');

export function createPlaces({landmarks,campus,data,sampler,mobility,interiors,onSelect}) {
  const places=new Map();
  const viewpoints=[];
  function add(m){
    m.short=names[m.id]||m.name;
    m.key=clean([m.short,m.name,m.tag,m.id,aliases[m.id]||''].join(' '));
    if(interiors.has(m.id)) m.room=true;
    places.set(m.id,m);
  }
  add({id:'overview',name:'全校鸟瞰',tag:'校园总览',kind:'outdoor',camPos:new V(825,873,1560),target:new V(-10,0,133)});
  for(const {meta:m} of landmarks) {
    const kind=['eryuan','ding','xiangxuehai','southgate','westgate','observatory','chuang'].includes(m.id)?'outdoor':
      ['jingwen','fang','canteen456','swimming'].includes(m.id)?'life':'study';
    add({...m,kind,anchor:m.anchor.clone().add(new V(0,m.id==='southgate'?-6.6:(m.labelOffsetY||4),0))});
  }
  for (const [id,name,x,z,pos,target,desc] of [
    ['lake','藜照湖',276,388,[337,18,483],[268,6,379],'沿湖岸步道向西，可望见杜厦图书馆的弧形外立面。傍晚不妨到水边看看落日和倒影。'],
    ['weihua','炜华体育场',-66,640,[-218,66,756],[-82,4,636],'沿跑道散步，或到看台旁看同学们训练。西侧是球场和方肇周体育馆。'],
    ['meiling','梅岭',-92,-66,[1,102,63],[-92,12,-66],'循着山间小径漫步，俯瞰教学区和校园林地。'],
    ['nanyong','南雍山',305,-520,[456,160,-278],[260,46,-502],'校园北部的山地景观，左涤江天文台坐落在附近。'],
  ]) {
    add({id,name,desc,tag:'校园景观',kind:'outdoor',nature:true,camPos:new V(...pos),target:new V(...target),anchor:new V(x,sampler.rawHeight(x,z)+7,z)});
  }
  for (const id of order){
    const m=places.get(id);
    if(m) viewpoints.push({id,label:m.short,placeId:id==='overview'?null:id,camPos:m.camPos,target:m.target});
  }
  const byId=new Map(data.buildings.map(b=>[b.id,b]));
  for(const hit of campus.hitBoxes) {
    const m=hit.userData;
    const b=byId.get(m.campusId);
    if(!b)continue;
    // Aim for the principal outside facade, never the centre of a courtyard.
    let longest=0,point;
    b.outer.forEach((a,i)=>{
      const v=b.outer[(i+1)%b.outer.length], dx=v[0]-a[0], dz=v[1]-a[1],l=Math.hypot(dx,dz);
      if(l<=longest)return;
      longest=l;
      const x=(v[0]+a[0])/2,z=(v[1]+a[1])/2;
      point=[x,z];
      for(const sign of [1,-1]){
        const px=x-4.9*sign*dz/l,pz=z+4.9*sign*dx/l;
        if(!mobility.blocked(px,pz)) {point=[px,pz];break;}
      }
    });
    add({...m,point,kind:b.category==='teaching'?'study':'life'});
  }
  const known=new Set([...places.values()].map(m=>clean(m.short)));
  data.pois.forEach((p,i)=>{
    if(!p.name||known.has(clean(p.name))||!Number.isFinite(p.x+p.z))return;
    const h=sampler.rawHeight(p.x,p.z);
    if(!Number.isFinite(h))return;
    const kind=/学院|实验|研究|培训|教学/.test(p.name)?'study':p.kind==='peak'?'outdoor':'life';
    add({id:'poi-'+i,name:p.name,tag:'地图兴趣点',desc:'来自校园地图数据的参考位置。可查看周边建筑，或沿校内道路前往附近。',kind,
      point:[p.x,p.z],target:new V(p.x,h+5,p.z),camPos:new V(p.x+65,h+69,p.z+85)});
    known.add(clean(p.name));
  });

  const list=$('views-bar'),search=$('place-search');
  let currentId='overview',filter='all';
  function renderList() {
    const query=clean(search.value.trim());
    const filtered=query||filter!=='all';
    const matches=filtered?[...places.values()].filter(m=>{
      if(!m.key.includes(query)) return false;
      return filter==='all'||(filter==='inside'?m.room:m.kind===filter);
    }):viewpoints.map(v=>places.get(v.id));
    const frag=document.createDocumentFragment();
    for(const m of matches) {
      const btn=document.createElement('button');
      btn.dataset.view=m.id;
      btn.classList.toggle('active',m.id===currentId);
      const icon=document.createElement('i');
      drawIcon(icon,m.id==='overview'?'orbit':m.room?'door':m.nature?'tree':m.isBuilding?'building':'pin');
      const label=document.createElement('span');
      label.textContent=m.id==='fang'?'方肇周体育馆 · 火立方':m.short;
      const tag=document.createElement('small');
      tag.textContent=m.room?'可进入':m.nature?'景观':m.tag?.split(/[·（]/)[0].slice(0,6);
      btn.append(icon,label,tag);
      btn.setAttribute('aria-label',m.short);
      btn.onclick=()=>onSelect(m.id);
      frag.append(btn);
    }
    if(!matches.length) {
      const p=document.createElement('p');p.textContent='没有找到匹配地点，试试其他名称或分类。';frag.append(p);
    }
    list.replaceChildren(frag);list.scrollTop=0;
  }
  $('place-filters').onclick=e=>{
    const b=e.target.closest('[data-filter]');
    if(!b)return;
    filter=b.dataset.filter;
    for(const el of $('place-filters').children) el.classList.toggle('active',el===b);
    renderList();
  };
  search.oninput=renderList;
  search.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing) list.querySelector('button')?.click();
    if(e.key==='ArrowDown') {e.preventDefault();list.querySelector('button')?.focus();}
  };
  list.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    e.preventDefault();
    (e.key==='ArrowDown'?e.target.nextElementSibling:e.target.previousElementSibling||search)?.focus();
  };
  renderList();

  const layer=$('labels-layer');
  const labels=viewpoints.filter(v=>v.placeId).map(({id},priority)=>{
    const m=places.get(id);
    const el=document.createElement('button'),txt=document.createElement('span');
    el.className='map-label'+(m.nature?' nature':'');txt.textContent=m.short;el.append(txt);
    el.onclick=()=>onSelect(id);
    layer.append(el);
    return {m,el,priority,pos:new V(),width:20+m.short.length*13,height:46};
  });
  let invalid=true, last=0;
  const oldPos=new V(Infinity,0,0),oldQuat=new THREE.Quaternion();
  const obstacles=['identity','dock','place-card','drawer','map-shell','nav-status','compass','toast','interact','room-bar','joystick','touch-actions'].map($);
  obstacles.push(document.querySelector('.tools'));
  let boxes=[];
  const overlap=(a,b)=>a.left<b.right+5&&a.right>b.left-5&&a.top<b.bottom+4&&a.bottom>b.top-4;
  const regional=new Set(['southgate','observatory','westgate','duxia','weihua','xingyun','nanyong','meiling']);
  function updateLabels(camera,enabled,mode,target,occluded) {
    const visible=enabled&&mode!=='inside';
    if(layer.hidden===visible){layer.hidden=!visible;invalid=true;}
    if(!visible)return;
    const t=performance.now();
    if(!invalid && t-last<32 && mode==='orbit')return;
    if(!invalid && oldPos.distanceToSquared(camera.position)<.00005 && oldQuat.angleTo(camera.quaternion)<.00008) return;
    if(invalid) {
      boxes=obstacles.filter(el=>el.offsetWidth>0).map(el=>el.getBoundingClientRect());
      for(const l of labels) {
        l.el.hidden=false;
        l.width=l.el.offsetWidth||l.width;
        l.height=l.el.offsetHeight||l.height;
      }
      invalid=false;
    }
    oldPos.copy(camera.position);oldQuat.copy(camera.quaternion);last=t;
    const w=innerWidth,h=innerHeight,small=w<=760;
    const orbit=mode==='orbit', distance=orbit?camera.position.distanceTo(target):0;
    const overview=distance>950;
    const placed=boxes.slice(),max=small?(overview?6:4):overview?11:orbit?7:3;
    const cutoff=orbit?Math.max(119,distance*1.65):mode==='fly'?Math.max(270,3*camera.position.y):205;
    for(const l of labels) {
      const d=camera.position.distanceTo(l.m.anchor);
      l.distance=d;
      l.rank=(l.m.id===currentId?-1e4:0)+(overview&&regional.has(l.m.id)?-330:0)
        +l.priority*(overview?9:5)+d*(overview?.05:.42);
      l.pos.copy(l.m.anchor).project(camera);
    }
    // While standing in front of a work keep remote signs off the work.
    if(!orbit)for(const l of labels){
      if(!['ding','chuang'].includes(l.m.id)||l.distance>20)continue;
      const hit=l.m.target.clone().project(camera);
      if(hit.z<=-1||hit.z>=1||Math.abs(hit.x)>1.3||Math.abs(hit.y)>1.3)continue;
      const scale=h/(2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2)));
      const r=3.36*scale/Math.max(1,l.distance-1.5);
      const x=(hit.x+1)*w*.5,y=(1-hit.y)*h*.5;
      placed.push({left:x-r,right:x+r,top:y-r,bottom:y+r});
    }
    labels.sort((a,b)=>a.rank-b.rank);
    for(const {m,el,width:pw,height:ph,pos:p,distance:d} of labels){
      const x=(p.x*.5+.5)*w,y=(.5-p.y*.5)*h;
      const b={left:x-pw*.5,top:y-ph,right:x+pw*.5,bottom:y};
      const away=orbit&&distance<255&&m.id!==currentId&&target.distanceTo(m.anchor)>distance*.70;
      const sculptureClose=(m.id==='ding'||m.id==='chuang')&&(d<42||m.id===currentId&&orbit&&distance<100);
      const unavailable=sculptureClose||away||p.z>=1||p.z<=-1||d<(orbit?23:14)||d>cutoff||b.left<8||b.top<8||b.right>w-8||b.bottom>h-10;
      const omit=unavailable||placed.length>=boxes.length+max||placed.some(r=>overlap(r,b))||
        (!overview&&occluded(m.id,m.anchor,d));
      el.hidden=omit;
      if(omit) continue;
      el.style.transform='translate3d('+Math.round(b.left)+'px,'+Math.round(b.top)+'px,0)';
      placed.push(b);
    }
  }
  function setActive(id){
    currentId=id; invalid=true;
    for (const b of list.querySelectorAll('button')) b.classList.toggle('active',id===b.dataset.view);
  }
  function destination(m,mode='walk') {
    const at=mobility.destination(m.id)||m.point||[m.anchor.x,m.anchor.z];
    return mobility.snap(...at,mode);
  }
  // Separate the sightseeing pose from the exact pathfinding goal. Taking a
  // few steps back keeps the entrance in frame and within interaction range.
  const approaches={
    duxia:[177.9,424.5,-.095,.21],jingwen:[-71.5,452.3,.31,.25],
    fang:[-155.1,551.5,1.32,.13],canteen456:[-275.8,697.9,-1.97,.08],
    observatory:[208.6,-470,.33,.12],history:[-20,377,.44,.22],
    xingyun:[410,442,.09,.20],swimming:[36.2,134.1,-2.42,.29],
    adminNorth:[444.7,579.8,-.157,.19],westgate:[-610,30,-1.45,.13],
    xiangxuehai:[-447,-59,.19,.14],
  };
  function approach(m,mode){
    if(m.id==='chuang'||m.id==='ding')return sculptureApproach(m,mode,mobility);
    const pose=approaches[m.id];
    if(!pose||(mode==='bike'&&['duxia','fang','canteen456'].includes(m.id)))return null;
    const [x,z,yaw,pitch]=pose;
    const point=mobility.snap(x,z,mode);
    if(Math.hypot(x-point[0],z-point[1])>4.5)return null;
    return {point,yaw,pitch};
  }
  const observer=new ResizeObserver(()=>invalid=true);
  obstacles.forEach(node=>observer.observe(node));
  return {places,viewpoints,setActive,destination,approach,updateLabels,refresh:()=>{invalid=true;},get current(){return currentId;}};
}
