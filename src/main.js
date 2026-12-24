import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TerrainSampler } from './utils.js';
import { createMaterialLibrary } from './textures.js';
import { buildCampus } from './campusBuilder.js';
import { frameSculpture } from './sculptureView.js';
import { createSculptureReflection } from './chuang.js';
import { buildAllLandmarks } from './landmarks.js';
import { addVenueDoors } from './venueDoors.js';
import { createAtmosphere } from './atmosphere.js';
import { createDetailManager, createStaticSnapshot } from './sceneDetail.js';
import { createLakeReflection } from './lakeReflection.js';
import { createMobility } from './mobility.js';
import { createNavigation } from './navigation.js';
import { createCampusLife } from './campusLife.js';
import { createInteriors } from './interiors.js';
import { createPlaces } from './places.js';
import { createInput } from './controls.js';
import { createMinimap } from './minimap.js';
import { initIcons, drawIcon } from './icons.js';

const $=id=>document.getElementById(id);
const all=q=>document.querySelectorAll(q);
const show=(element,visible)=>element.classList.toggle('hidden',!visible);
const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const V=THREE.Vector3;
const {clamp,degToRad}=THREE.MathUtils;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const touch=()=>innerWidth<761||matchMedia('(pointer: coarse)').matches;
const hourFormat=h=>String(Math.floor(h)%24).padStart(2,'0')+':'+String(Math.floor(h*60+1e-5)%60).padStart(2,'0');
function active(button,isActive){
  button.classList.toggle('active',isActive);
  button.setAttribute('aria-pressed',String(isActive));
}
let toastTimer,toastMode;
function toast(text,ms=3400,mode=null){
  toastMode=mode;
  clearTimeout(toastTimer);
  $('toast').textContent=text;
  show($('toast'),!!text);
  if(text)toastTimer=setTimeout(()=>show($('toast'),false),ms);
}
async function progress(percent,label){
  $('loading-bar').style.width=percent+'%';
  $('loading-step').textContent=label;
  await nextFrame();
}
function download(blob,name){
  const a=document.createElement('a'),url=URL.createObjectURL(blob);
  a.download=name;a.href=url;
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),8000);
}

async function main(){
  initIcons();
  $('retry').onclick=()=>location.reload();
  await progress(6,'读取校园道路与建筑轮廓…');
  const [response,sculpture]=await Promise.all(['campus.json','chuang.bin'].map(file=>fetch(import.meta.env.BASE_URL+'data/'+file)));
  if(!sculpture.ok)throw new Error('《闯》雕塑加载失败，HTTP '+sculpture.status);
  if(!response.ok)throw new Error('校园数据加载失败，HTTP '+response.status);
  const data=await response.json();
  const canvas=$('scene-canvas');
  const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:false});
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.setSize(innerWidth,innerHeight,false);
  const scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(42,innerWidth/innerHeight,.35,18000);
  camera.position.set(825,873,1560);
  const controls=new OrbitControls(camera,canvas);
  controls.enableDamping=true;controls.dampingFactor=.096;
  controls.minDistance=6;controls.maxDistance=4600;
  controls.maxPolarAngle=Math.PI*.494;
  controls.screenSpacePanning=false;
  controls.target.set(-10,0,133);
  controls.update();
  await progress(15,'绘制石材、玻璃、草地与林冠…');
  const M=createMaterialLibrary();
  const sampler=new TerrainSampler(data.terrain, data.landmarks?.observatory);
  await progress(33,'生成 '+data.buildings.length+' 栋建筑与 '+data.roads.length+' 条道路…');
  const campus=buildCampus(M,data,sampler);
  const modelRoot=new THREE.Group();
  modelRoot.name='南大仙林校区_3D模型';
  modelRoot.add(campus.root);
  scene.add(modelRoot,...campus.outsideScenery);
  await progress(51,'构建地标、桥梁与湖岸…');
  const landmarks=buildAllLandmarks(M,data,sampler,await sculpture.arrayBuffer());
  addVenueDoors(landmarks,M);
  for(const lm of landmarks)modelRoot.add(lm.group);
  modelRoot.updateMatrixWorld(true);
  const snapshot=createStaticSnapshot(modelRoot);
  await progress(61,'布置光影与四季景观…');
  const world={scene,camera,renderer,modelRoot,M,data,sampler,trees:campus.treePlacements,outsideScenery:campus.outsideScenery};
  const atmosphere=createAtmosphere(world);
  const detail=createDetailManager(scene,modelRoot,renderer,camera,atmosphere.sun);
  const reflection=createLakeReflection(world);
  const statueReflection=createSculptureReflection(world,landmarks.find(l=>l.meta.id==='chuang'));
  await progress(69,'连通校园路网，设置步行与骑行区域…');
  const trunks=campus.treePlacements.map(t=>[t.x,t.z,.22*t.s]);
  for(const p of campus.lampPositions)trunks.push([p.x,p.z,.12]);
  const flightVolumes=landmarks.flatMap(l=>l.volumes||[]);
  const mobility=createMobility({data,sampler,landmarks,trunks,flightVolumes});
  const interiors=createInteriors();
  const navigation=createNavigation({scene,data,mobility,trunks});
  await progress(76,'安排校车、行人和场馆活动…');
  const life=createCampusLife({...world,mobility});
  const app=$('app');
  const ui=createPlaces({data,landmarks,campus,mobility,sampler,interiors,onSelect:choosePlace});
  const {places,viewpoints}=ui;
  const s={mode:'orbit',hour:10+20/60,weather:'clear',season:'summer',cycle:false,labels:true,quality:'auto',
    drawer:null,place:null,room:null,flight:null,tour:false,stopped:false,hero:true};
  let roomReturn=null,player=spawnAt(mobility.spawn,'walk',-.16),navState=navigation.getState();
  let tourIndex=0,tourTimer=0,clockMinute=-1,focusId='overview',lastNav=0,lastHint='',lastCompass=NaN;
  let touchedGround=false,elapsed=0;
  const bearing=new V(),forward=new V(),right=new V(),motion=new V(),orbitOffset=new V(),up=new V(0,1,0);
  const tourOrder=['southgate','eryuan','ding','duxia','jingwen','fang','chuang','canteen456','weihua','westgate','xiangxuehai','observatory','swimming','adminNorth','xingyun','lake','overview'];
  const entryPoints=[...places.values()].filter(m=>m.room).map(m=>({m,p:ui.destination(m)}));
  const map=createMinimap({data,places:ui,mobility,navigate,onToggle:open=>{
    if(open){setDrawer(null);closeCard();stopTour();toast('');}
    setInputState();
    ui.refresh();
  }});
  const input=createInput({camera,renderer,controls,landmarks,campus,
    mode:()=>s.mode,paused,look:(dx,dy)=>{
      player.yaw+=dx;player.pitch=clamp(player.pitch+dy,-1.48,1.48);
    },escape,interact,toggleMap:()=>map.toggle(),manual:()=>{
      if(paused())return;
      if(!s.flight&&!s.tour&&!focusId&&!ui.current)return;
      stopTour();s.flight=null;s.hero=false;
      focusId=null;ui.setActive('');
    },select:(id,focus)=>{
      if(!id){dismissCard();return;}
      const place=places.get(id);
      if(focus)choosePlace(id);
      else {
        ui.setActive(id);openCard(place);
        if(['ding','chuang'].includes(id)&&camera.position.distanceTo(place.target)<42){
          focusId=id;reframeSculpture();
        }
      }
    }
  });

  function paused(){return !!(s.drawer||map.large||s.stopped||document.hidden);}
  function setInputState(){
    input.reset();
    controls.enabled=s.mode==='orbit'&&!paused();
    canvas.style.cursor=s.mode==='orbit'?'grab':'crosshair';
    if(!controls.enabled&&s.mode==='bike')player.speed=0;
  }
  function setDrawer(name){
    if(name&&map.large)map.toggle(false);
    s.drawer=name;
    if(name){
      stopTour();closeCard();toast('');
      $('panel-heading').textContent=({places:'校园地点',atmosphere:'时间与天气',settings:'工具与设置'})[name];
      for(const p of all('.panel'))p.hidden=p.id!=='panel-'+name;
    }
    const drawer=$('drawer');
    show(drawer,!!name);
    drawer.classList.toggle('places',name==='places');
    app.classList.toggle('panel-open',!!name);
    for(const b of all('[data-drawer]'))b.setAttribute('aria-expanded',String(b.dataset.drawer===name));
    if (name==='places'&&!touch()) $('place-search').focus({preventScroll:true});
    if (!name&&drawer.contains(document.activeElement)) document.activeElement.blur();
    setInputState();ui.refresh();
  }
  function escape(){
    if(s.drawer)setDrawer(null);
    else if(map.large)map.toggle(false);
    else if(s.place)dismissCard();
    else if(s.room)exitRoom();
    else if(s.tour){stopTour();s.flight=null;}
    else if(navState.status!=='idle')cancelNav();
    else if(s.mode!=='orbit')setMode('orbit');
    else if(s.flight)s.flight=null;
  }
  function closeCard(){
    if(s.place&&camera.view?.enabled)camera.clearViewOffset();
    s.place=null;
    show($('place-card'),false);
    app.classList.remove('viewing-place');
    ui.refresh();
  }
  function openCard(m){
    if(!m||m.id==='overview'){ closeCard();return; }
    s.place=m.id;toast('');
    $('place-title').textContent=m.name;
    $('place-tag').textContent=m.tag;
    $('place-desc').textContent=m.desc||'';
    $('place-card').classList.remove('expanded');
    $('place-expand').textContent='展开介绍';
    show($('btn-place-inside'),m.room);
    show($('place-card'),true);
    $('place-expand').hidden=$('place-desc').scrollHeight<=$('place-desc').clientHeight+1;
    app.classList.add('viewing-place');
    ui.refresh();
  }
  function choosePlace(id){
    setDrawer(null);
    if(s.room)exitRoom();
    const m=places.get(id);
    if(!m)return;
    stopTour();ui.setActive(id);
    if(s.mode==='orbit'||id==='overview')goView(id,false,true);
    else openCard(m);
  }

  // Each state has a single camera owner. Orbit damping is flushed before a
  // preset, then only the preset interpolator can move the camera until arrival.
  function projection(){
    if(camera.view?.enabled)camera.clearViewOffset();
    const height=Math.max(1,innerHeight);
    camera.aspect=innerWidth/height;
    camera.near=s.mode==='orbit'?.38:.065;
    camera.far=s.mode==='inside'?320:18000;
    camera.fov=s.mode==='orbit'?(camera.aspect<.87?51:42):s.mode==='bike'?75:s.mode==='fly'?65:68;
    camera.updateProjectionMatrix();
  }
  function resetOrbit(){
    controls.enableDamping=false;
    controls.update();
    controls.enableDamping=true;
  }
  function pose(m,hero=false){
    if(camera.view?.enabled)camera.clearViewOffset();
    const pos=m.camPos.clone(),target=m.target.clone();
    const aspect=camera.aspect;
    if(hero) {
      const inset=clamp((1.32-aspect)/.87,0,1);
      pos.set(332-54*inset,137-12*inset,802+103*inset);
      target.set(139+17*inset,2,403+43*inset);
    } else if(m.id==='overview'){
      if(aspect<.95){
        pos.set(335,1560,Math.min(3500,1460+760/Math.max(.32,aspect)));
        target.set(0,0,65);
      } else {
        const k=clamp(1.47/aspect,1,1.34);
        pos.sub(target).multiplyScalar(k).add(target);
      }
    } else if(m.id==='chuang'||m.id==='ding'){
      frameSculpture(camera,m,pos,target);
    } else if(m.id==='southgate'&&aspect<.92){
      const d=clamp(48/aspect,57,143);
      pos.set(240+d*Math.sin(.16),.22*d+1.68,846.5+d*Math.cos(.16));
      target.set(240,2.8,846.5);
    } else if(aspect<1.42){
      const ratio=clamp((m.isBuilding?1.01:1.28)/aspect*(aspect<.87?.80:1),1,2.7);
      pos.sub(target).multiplyScalar(ratio).add(target);
      if(aspect<.9 && m.id!=='overview'){
        pos.y+=Math.min(55,Math.max(0,ratio-1)*18);
        target.y-=Math.min(30,pos.distanceTo(target)*.065);
      }
    }
    // OrbitControls prevents a below-target view, so aim just below eye level
    // instead of silently lifting the camera at the end of a flight.
    const horiz=Math.hypot(pos.x-target.x,pos.z-target.z);
    if(pos.y<target.y+horiz*.02)pos.y=target.y+horiz*.02;
    return {pos,target};
  }
  function setRole(mode){
    if(toastMode&&mode!==toastMode)toast('');
    s.mode=mode;
    app.dataset.mode=mode;
    app.classList.toggle('indoors',mode==='inside');
    for(const b of all('#dock [data-mode]'))active(b,b.dataset.mode===mode);
    projection();setInputState(); ui.refresh();
  }
  function goView(id,instant=false,showCard=false,auto=false,hero=false){
    const m=places.get(id);
    if(!m?.camPos)return false;
    if(!auto)stopTour();
    if(s.room)exitRoom();
    if(map.large)map.toggle(false);
    if(s.drawer)setDrawer(null);
    cancelNav();
    const fromOrbit=s.mode==='orbit';
    if(!fromOrbit) setRole('orbit');
    if(fromOrbit)resetOrbit();
    ui.setActive(id);focusId=id;s.hero=hero;
    if(showCard&&id!=='overview')openCard(m);else closeCard();
    const dest=pose(m,hero);
    if(instant||reduced.matches||!fromOrbit){
      s.flight=null;
      camera.position.copy(dest.pos);controls.target.copy(dest.target);
      controls.update();camera.updateMatrixWorld();
    } else {
      const d=camera.position.distanceTo(dest.pos);
      s.flight={start:camera.position.clone(),aim:controls.target.clone(),...dest,t:0,duration:clamp(.95+d*.0008,1.06,2.25),
        arc:Math.min(240,d*.185)};
    }
    return true;
  }
  function stopTour(){
    if(!s.tour)return;
    s.tour=false;tourTimer=0;
    active($('btn-tour'),false);
    $('tour-text').textContent='自动巡游';$('btn-tour').title='自动巡游';
    drawIcon($('btn-tour').querySelector('i'),'play');
  }
  function startTour(){
    if(s.room)exitRoom();
    setDrawer(null);
    s.tour=true;tourIndex=0;tourTimer=6.1;
    active($('btn-tour'),true);
    $('tour-text').textContent='停止巡游';$('btn-tour').title='停止巡游';
    drawIcon($('btn-tour').querySelector('i'),'pause');
    goView(tourOrder[0],false,false,true);
  }
  function orbitTick(dt,axes){
    const flight=s.flight;
    if(flight){
      flight.t+=dt;
      const t=Math.min(1,flight.t/flight.duration);
      const k=t*t*(3-2*t);
      camera.position.lerpVectors(flight.start,flight.pos,k);
      camera.position.y+=Math.sin(k*Math.PI)*flight.arc;
      controls.target.lerpVectors(flight.aim,flight.target,k);
      if(t>=1)s.flight=null;
    } else if(s.tour){
      tourTimer-=dt;
      if(!reduced.matches&&tourTimer>1&&tourTimer<5) {
        orbitOffset.subVectors(camera.position,controls.target).applyAxisAngle(up,.033*dt);
        camera.position.addVectors(orbitOffset,controls.target);
      }
      if(tourTimer<=0){
        tourIndex=(tourIndex+1)%tourOrder.length;
        goView(tourOrder[tourIndex],false,false,true);
        tourTimer=6.1;
      }
    } else if(axes.forward||axes.right) {
      camera.getWorldDirection(forward);forward.y=0;forward.normalize();
      right.crossVectors(forward,up).normalize();
      const step=clamp(camera.position.distanceTo(controls.target)*.8,18,320)*dt;
      motion.set(0,0,0).addScaledVector(forward,axes.forward).addScaledVector(right,axes.right).normalize().multiplyScalar(step);
      camera.position.add(motion);controls.target.add(motion);
    }
    controls.update();
  }
  function spawnAt(point,mode,yaw=0){
    const [x,z]=mobility.snap(...point,mode);
    return {x,z,y:mobility.ground(x,z)+mobility.eyeHeight(mode),yaw,pitch:0,speed:0};
  }
  function placePlayer(m,mode='walk'){
    const pose=ui.approach(m,mode);
    const point=pose?.point||ui.destination(m,mode),target=m.target||m.anchor;
    const yaw=pose?.yaw??Math.atan2(target.x-point[0],point[1]-target.z);
    player=spawnAt(point,mode,yaw);
    player.pitch=pose?.pitch||0;
    touchedGround=true;
  }
  function syncCamera(){
    camera.position.set(player.x,player.y,player.z);
    camera.rotation.set(player.pitch,-player.yaw,0,'YXZ');
    camera.updateMatrixWorld();
  }
  function setMode(mode,{silent=false,here=false}={}){
    if(!['orbit','walk','bike','fly'].includes(mode))return false;
    if(s.room)exitRoom();
    const previous=s.mode;
    const selected=s.place&&places.get(s.place);
    if(map.large)map.toggle(false);
    if(s.drawer)setDrawer(null);
    s.flight=null;stopTour();closeCard();
    if(mode==='orbit')return goView('overview',previous!=='orbit');
    if(mode===previous&&!selected)return true;
    if(mode==='fly'){
      cancelNav();
      camera.getWorldDirection(bearing);
      const [x,z]=mobility.snap(camera.position.x,camera.position.z,'fly');
      player={x,z,y:clamp(Math.max(camera.position.y,mobility.ground(x,z)+7),-10,650),yaw:Math.atan2(bearing.x,-bearing.z),pitch:Math.asin(clamp(bearing.y,-1,1)),speed:0};
      if(previous==='orbit'&&focusId==='overview'){
        player.x=268;player.z=986;player.y=90;player.pitch=-.27;player.yaw=-.16;
      }
      mobility.prepareFlight(player);
    } else if(selected&&previous==='orbit'&&!here){
      placePlayer(selected,mode);
    } else if(previous==='fly'){
      player=spawnAt([player.x,player.z],mode,player.yaw);
    } else if(previous==='orbit'&&!here&&focusId&&focusId!=='overview'){
      placePlayer(places.get(focusId),mode);
    } else {
      player=spawnAt([player.x,player.z],mode,player.yaw);
    }
    if(mode!=='fly')touchedGround=true;
    focusId=null;
    ui.setActive('');
    setRole(mode);syncCamera();
    if(!silent){
      const hints=touch()?{walk:'左侧摇杆移动，滑动画面转向',bike:'摇杆前推骑行，左右转向',fly:'推摇杆飞行，右侧按钮升降'}:
        {walk:'WASD 移动 · 拖动转向 · Shift 加速 · E 互动',bike:'W 骑行 · A / D 转向 · 空格刹车',fly:'WASD 飞行 · 空格上升 · Ctrl 下降 · Shift 加速'};
      toast(hints[mode],3200,mode);
    }
    return true;
  }
  function goNear(){
    const m=places.get(s.place);
    if(!m)return;
    const mode=s.mode==='bike'?'bike':'walk';
    stopTour();cancelNav();s.flight=null;
    placePlayer(m,mode);
    closeCard();setRole(mode);syncCamera();ui.setActive('');
    toast('已到'+m.short+'附近',1700,mode);
  }
  function enterRoom(id){
    const m=places.get(id);
    if(!m?.room)return false;
    if(s.room)exitRoom();
    stopTour();s.flight=null;
    setDrawer(null);if(map.large)map.toggle(false);
    cancelNav();closeCard();
    const room=interiors.enter(id);
    if(!room)return false;
    // Restore at the outdoor entrance even if entry was initiated from a
    // distant aerial shot. Indoor coordinates never overwrite world coordinates.
    if(s.mode!=='walk'||nearby?.id!==id)placePlayer(m);
    roomReturn={...player,yaw:player.yaw+Math.PI,pitch:0,speed:0};
    s.room=room;player={...room.spawn};
    $('room-title').textContent=m.short;
    show($('room-bar'),true);setRole('inside');syncCamera();ui.setActive('');
    toast(touch()?'左侧移动，滑动转向。靠近光标可互动':'WASD 移动 · 拖动转向 · 靠近光标按 E',2900);
    return true;
  }
  function exitRoom(){
    if(!s.room)return false;
    if(s.drawer)setDrawer(null);
    interiors.exit();s.room=null;
    player=roomReturn;roomReturn=null;
    show($('room-bar'),false);toast('');
    setRole('walk');syncCamera();
    return true;
  }
  let nearby=null;
  function updateInteraction(){
    let text='';
    nearby=null;
    if(s.room)text=interiors.prompt(player);
    else if(s.mode==='walk'&&!s.place){
      for(const {m,p} of entryPoints) {
        if(Math.hypot(player.x-p[0],player.z-p[1])<9.5 &&
           Math.abs(player.y-mobility.ground(...p)-1.68)<2.25) {
          nearby=m; text='进入'+m.short;break;
        }
      }
    }
    if(text!==lastHint){
      lastHint=text;
      $('interact').querySelector('span').textContent=text;show($('interact'),!!text);
      ui.refresh();
    }
  }
  function interact(){
    if(paused())return;
    if(s.room){
      const message=interiors.interact(player);
      if(message==='exit')exitRoom();
      else if(message)toast(message,4200);
    } else if(nearby)enterRoom(nearby.id);
  }
  function updateNav(force=false){
    if(!force&&elapsed-lastNav<.085)return;
    lastNav=elapsed;
    navState=navigation.getState();
    const {status,name,next,remaining}=navState;
    show($('nav-status'),status!=='idle');
    if(status==='idle')return;
    $('nav-title').textContent=name;
    const moving=status==='following';
    const desc={planning:'正在规划路线…',arrived:'已到达目的地',unreachable:'当前没有可通行路线'};
    $('nav-detail').textContent=moving?(s.mode==='bike'?'骑行':'步行')+' · 剩余 '+Math.ceil(remaining)+' 米':desc[status];
    $('nav-arrow').hidden=!moving;
    if(next){
      const angle=Math.atan2(next[0]-player.x,player.z-next[1])-player.yaw;
      $('nav-arrow').style.transform='rotate('+angle+'rad)';
    }
  }
  function cancelNav(){
    navigation.cancel();
    updateNav(true);
    ui.refresh();
  }
  async function navigate(to,name){
    if(s.room)exitRoom();
    if(s.drawer)setDrawer(null);
    if(map.large)map.toggle(false);
    const fromGate=!touchedGround&&s.mode==='orbit';
    closeCard();
    if(s.mode!=='bike' && s.mode!=='walk')setMode('walk',{silent:true,here:true});
    if(fromGate)toast('从南大门出发，沿绿色路线前往'+name,3200);
    const start=[player.x,player.z];
    const ticket=navigation.start(start,to,s.mode,name);
    updateNav(true);
    const ok=await ticket;
    updateNav(true);
    if(ok&&navState.next&&Math.hypot(player.x-start[0],player.z-start[1])<.2){
      const path=navState.points;
      const p=path.find(q=>Math.hypot(q[0]-player.x,q[1]-player.z)>2)||navState.next;
      player.yaw=Math.atan2(p[0]-player.x,player.z-p[1]);
      player.pitch=-.1;
      syncCamera();
    }
    return ok;
  }
  function navigateTo(id) {
    const m=places.get(id);
    if(!m||id==='overview')return Promise.resolve(false);
    return navigate(ui.destination(m),m.short);
  }

  function clockUI(force=false){
    const minute=Math.floor(s.hour*60+1e-5);
    if(!force&&minute===clockMinute)return;
    clockMinute=minute;
    const stamp=hourFormat(s.hour);
    $('time-range').value=String(minute);
    $('clock-value').textContent=$('time-readout').textContent=stamp;
    const sunset=12+({summer:7,winter:5.2,autumn:6.1,spring:6.1})[s.season];
    const phase=s.hour>sunset+.6||s.hour<24-sunset-.6?'night':Math.abs(s.hour-sunset)<1.5||Math.abs(s.hour-24+sunset)<1.5?'dusk':'day';
    drawIcon($('btn-time').querySelector('i'),s.weather!=='clear'?s.weather:phase==='night'?'moon':'sun');
    for(const b of all('[data-light]'))active(b,b.dataset.light===phase);
    for(const b of all('[data-season]'))active(b,b.dataset.season===s.season);
    for(const b of all('[data-weather]'))active(b,b.dataset.weather===s.weather);
    for(const b of all('[data-quality]'))active(b,b.dataset.quality===s.quality);
    $('clock-cycle').checked=s.cycle;
  }
  function setOptions(opts){
    if(['spring','summer','autumn','winter'].includes(opts.season))s.season=opts.season;
    if(['clear','rain','snow'].includes(opts.weather))s.weather=opts.weather;
    if(Number.isFinite(opts.hour))s.hour=((opts.hour%24)+24)%24;
    if(typeof opts.cycle==='boolean')s.cycle=opts.cycle;
    if(['high','medium','low','auto'].includes(opts.quality)){
      s.quality=opts.quality;detail.setQuality(s.quality);
    }
    clockUI(true);
  }
  function lighting(mode){
    const dusk=({summer:18.6,winter:16.9,autumn:17.75,spring:17.75})[s.season];
    const h=({day:10+20/60,dusk,night:20.75})[mode];
    if(h!==undefined)setOptions({hour:h,cycle:false,weather:mode==='day'?'clear':s.weather});
  }
  function labels(v){
    s.labels=!!v;$('btn-labels').setAttribute('aria-pressed',String(s.labels));ui.refresh();
  }
  function setSound(wanted){
    $('btn-sound').setAttribute('aria-pressed',String(wanted));
    return life.setSound(wanted).then(result=>{
      $('btn-sound').setAttribute('aria-pressed',String(!!result));
      if(wanted&&!result&&life.getStats().sound.error)toast('环境音无法加载，请检查本地音频文件');
      return result;
    });
  }
  let exporting=false;
  async function exportGLB(downloadFile=false){
    if(exporting)return null;
    exporting=true;
    $('btn-export').disabled=true;
    $('export-text').textContent='正在打包…';toast('正在导出静态校园与贴图…',60000);
    try{
      const {GLTFExporter}=await import('three/examples/jsm/exporters/GLTFExporter.js');
      await nextFrame();
      const glb=await new GLTFExporter().parseAsync(snapshot(),{binary:true,onlyVisible:true,maxTextureSize:1024});
      if(downloadFile)download(new Blob([glb],{type:'model/gltf-binary'}),'南京大学仙林校区_3D.glb');
      toast('校园模型已生成 · '+(glb.byteLength/1048576).toFixed(1)+' MiB');
      return glb;
    }catch(err){
      toast('导出失败，'+err.message);
      throw err;
    }finally{
      exporting=false;
      $('btn-export').disabled=false;$('export-text').textContent='导出校园 GLB';
    }
  }
  function shot(){
    const dpr=renderer.getPixelRatio();
    const target=Math.min(2.25,Math.max(dpr,1920/Math.max(innerWidth,innerHeight)));
    // Copy the WebGL frame immediately, without any DOM controls.
    try {
      if(target!==dpr)renderer.setPixelRatio(target);
      renderer.render(s.room?.scene||scene,camera);
      canvas.toBlob(blob=>{
        if(!blob){toast('未能生成截图');return;}
        download(blob,'仙林校区_'+s.season+'_'+hourFormat(s.hour).replace(':','')+'.png');
        toast('已保存当前视角');
      },'image/png');
    } finally {
      if(target!==dpr)renderer.setPixelRatio(dpr);
    }
  }
  for(const b of all('[data-drawer]'))b.onclick=()=>setDrawer(s.drawer===b.dataset.drawer?null:b.dataset.drawer);
  for(const b of all('#dock [data-mode]'))b.onclick=()=>setMode(b.dataset.mode);
  for(const b of all('[data-light]'))b.onclick=()=>lighting(b.dataset.light);
  for(const key of ['season','weather','quality']){
    for(const b of all('[data-'+key+']')) b.onclick=()=>setOptions({[key]:b.dataset[key]});
  }
  $('btn-home').onclick=()=>goView('overview',false,false,false,true);
  $('btn-tour').onclick=()=>{if(s.tour){stopTour();s.flight=null;}else startTour();};
  $('close-drawer').onclick=()=>setDrawer(null);
  $('btn-nav-cancel').onclick=cancelNav;
  $('btn-labels').onclick=()=>labels(!s.labels);
  $('btn-sound').onclick=()=>setSound($('btn-sound').getAttribute('aria-pressed')!=='true');
  $('btn-shot').onclick=shot;
  $('btn-export').onclick=()=>exportGLB(true).catch(console.error);
  function reframeSculpture(){
    if(s.mode!=='orbit'||!['ding','chuang'].includes(focusId))return;
    const dest=pose(places.get(focusId));
    if(s.flight)Object.assign(s.flight,dest);
    else {
      camera.position.copy(dest.pos);controls.target.copy(dest.target);
      controls.update();camera.updateMatrixWorld();ui.refresh();
    }
  }
  function dismissCard(){
    const selected=s.place;
    closeCard();
    if(s.mode==='orbit'&&['ding','chuang'].includes(selected)&&camera.position.distanceTo(places.get(selected).target)<42){
      focusId=selected;reframeSculpture();
    }
  }
  $('btn-place-close').onclick=dismissCard;
  $('place-expand').onclick=()=>{
    const expanded=$('place-card').classList.toggle('expanded');
    $('place-expand').textContent=expanded?'收起介绍':'展开介绍';
    reframeSculpture();
  };
  $('btn-place-focus').onclick=goNear;
  $('btn-place-nav').onclick=()=>navigateTo(s.place);
  $('btn-place-inside').onclick=()=>enterRoom(s.place);
  $('btn-exit-room').onclick=exitRoom;
  $('interact').onclick=interact;
  $('time-range').oninput=e=>setOptions({hour:Number(e.target.value)/60,cycle:false});
  $('clock-cycle').onchange=e=>setOptions({cycle:e.target.checked});
  $('btn-fullscreen').onclick=async()=>{
    try{
      if(document.fullscreenElement)await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    }catch{toast('当前浏览器不支持全屏模式');}
  };
  document.addEventListener('fullscreenchange',()=>{
    $('btn-fullscreen').querySelector('span').textContent=document.fullscreenElement?'退出全屏':'全屏浏览';
  });
  document.addEventListener('pointerdown',e=>{
    if(map.large&&!$('map-shell').contains(e.target)){map.toggle(false);return;}
    if(s.drawer&&!$('drawer').contains(e.target)&&!e.target.closest('[data-drawer]'))setDrawer(null);
  },true);
  document.addEventListener('visibilitychange',()=>{
    input.reset();player.speed=s.room?player.speed:0;
    if(document.hidden && $('btn-sound').getAttribute('aria-pressed')==='true')life.setSound(false);
    if(!document.hidden&&$('btn-sound').getAttribute('aria-pressed')==='true')setSound(true);
  });
  window.addEventListener('resize',()=>{
    projection();
    renderer.setSize(innerWidth,innerHeight,false);
    if(s.mode==='orbit'&&focusId&&places.has(focusId)){
      const dest=pose(places.get(focusId),s.hero);
      s.flight=null;camera.position.copy(dest.pos);controls.target.copy(dest.target);controls.update();
    }
    ui.refresh();
  });
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();s.stopped=true;setInputState();
    toast('图形设备已断开，正在等待恢复。',120000);
  });
  canvas.addEventListener('webglcontextrestored',()=>location.reload());

  const frameOptions={};
  function update(dt,prepare=false){
    elapsed+=dt;
    if(s.cycle){s.hour=(s.hour+dt*.05)%24;clockUI();}
    const axes=input.sample();
    if(s.mode==='orbit'){
      if(!paused())orbitTick(dt,axes);
    } else {
      if(!paused()){
        if(s.room)interiors.step(player,axes,dt);
        else mobility.step(player,axes,dt,s.mode);
      }
      syncCamera();
      if(s.mode==='walk'||s.mode==='bike'){
        if(navState.status!=='idle'){
          navigation.update(player.x,player.z,s.mode,dt);
          updateNav();
        }
      }
    }
    updateInteraction();
    if(!s.room)detail.update(dt);
    Object.assign(frameOptions,{hour:s.hour,weather:s.weather,mode:s.mode,speed:paused()?0:player.speed,
      season:s.season,indoors:!!s.room,quality:detail.tier,target:controls.target});
    atmosphere.update(dt,frameOptions);
    frameOptions.night=atmosphere.night;
    life.update(dt,frameOptions);
    if(s.room)interiors.update(dt,{hour:s.hour,night:frameOptions.night>.63});
    camera.updateMatrixWorld();
    if(prepare)return;
    statueReflection(frameOptions);
    reflection.update(dt,frameOptions);
    renderer.render(s.room?.scene||scene,camera);
    ui.updateLabels(camera,s.labels&&!s.room&&!map.large&&!s.tour,s.mode,controls.target,input.occluded);
    if(!s.room){
      map.update(player,s.mode,navState);
      const dir=camera.getWorldDirection(bearing);
      const yaw=Math.atan2(dir.x,-dir.z);
      if(!Number.isFinite(lastCompass)||Math.abs(lastCompass-yaw)>.001){
        $('compass').style.transform='rotate('+(-yaw)+'rad)';
        $('compass').querySelector('span').style.transform='rotate('+yaw+'rad)';
        lastCompass=yaw;
      }
    }
    input.updateHover();
  }
  function setCamera(pos,target){
    if(s.room)exitRoom();
    if(map.large)map.toggle(false);
    setDrawer(null);closeCard();stopTour();cancelNav();s.flight=null;
    setRole('orbit');focusId=null;ui.setActive('');
    resetOrbit();
    camera.position.fromArray(pos);controls.target.fromArray(target);controls.update();camera.updateMatrixWorld();
  }
  function getStats(){
    return {...campus.stats,landmarks:landmarks.length,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,
      geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures,detail:detail.getStats(),
      world:atmosphere.getStats(),reflection:reflection.getStats(),life:life.getStats()};
  }
  function getState(){
    return {mode:s.mode,hour:s.hour,weather:s.weather,season:s.season,cycle:s.cycle,labels:s.labels,hero:s.hero&&s.mode==='orbit',
      drawer:s.drawer,place:s.place,view:ui.current,touring:s.tour,flight:!!s.flight,quality:s.quality,
      player:{...player},room:interiors.getStats(),navigation:navigation.getState(),map:map.large,
      interaction:lastHint,liveTime:elapsed};
  }

  await progress(88,'准备光影、天空与校园地图…');
  clockUI(true);labels(true);setRole('orbit');goView('overview',true,false,false,true);
  update(0,true);
  await progress(90,'准备建筑材质与天空光照…');
  // Link the offscreen and display passes without pausing midway through a tour.
  await renderer.compileAsync(scene,camera);
  await progress(96,'绘制校园与湖面倒影…');
  if(detail.tier!=='low')await reflection.prepare();
  update(0);
  await progress(100,'欢迎来到仙林校区');
  const clock=new THREE.Clock();
  function tick(){
    requestAnimationFrame(tick);
    const dt=Math.min(.1,clock.getDelta());
    if(!s.stopped&&!document.hidden)update(dt);
  }
  window.__campusApp={
    scene,camera,controls,renderer,modelRoot,data,landmarks,viewpoints,
    setView:(id,immediate=false)=>goView(id,immediate,!immediate),
    setCamera,setLighting:lighting,setLabelsVisible:labels,setMode,setOptions,
    getState,getStats,exportGLB:()=>exportGLB(false),enterRoom,exitRoom,navigateTo,cancelNav,setSound,
  };
  tick();
  $('loading').classList.add('fade-out');
  setTimeout(()=>$('loading')?.remove(),520);
}
main().catch(error=>{
  console.error(error);
  if($('loading-step')){
    $('loading-step').textContent='加载失败 · '+error.message;
    show($('retry'),true);
  }
});
