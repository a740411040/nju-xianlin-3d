// Local acceptance run. node scripts/verify_round8.mjs [dist-directory] [results-directory] [--export]
import { chromium } from 'playwright-core';
import { overlapsParking } from '../src/parkedVehicles.js';
import { PARK_X, PARK_Z, QUAY, atSquare } from '../src/librarySite.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const root = path.resolve(args[0] || path.join(project, 'dist'));
const out = path.resolve(args[1] || path.join(project, 'verification', 'round8'));
assert(fs.existsSync(path.join(root,'index.html')), 'Build the app first');
fs.mkdirSync(out, {recursive:true});
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.mp3':'audio/mpeg'};
const server = http.createServer((req, res) => {
  const request = new URL(req.url,'http://localhost/').pathname;
  const file = path.resolve(root, '.' + (request === '/' ? '/index.html' : decodeURIComponent(request)));
  if (!file.startsWith(root + path.sep) || !fs.statSync(file,{throwIfNoEntry:false})?.isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type',mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const url = 'http://127.0.0.1:' + server.address().port + '/';
const summary = {errors:[],renders:{},rooms:[]};
let browser, page;
const get = () => page.evaluate(() => window.__campusApp.getState());
const stats = () => page.evaluate(() => window.__campusApp.getStats());
const call = (method, ...args) => page.evaluate(([m,params]) => window.__campusApp[m](...params),[method,args]);
const click = selector => page.locator(selector).click({timeout:6500});
const tap = selector => page.locator(selector).tap({timeout:6500});
const sleep = ms => page.waitForTimeout(ms);
const wait = (frames=5) => page.evaluate(n => new Promise(resolve => {
  const tick = () => --n <= 0 ? resolve() : requestAnimationFrame(tick);
  requestAnimationFrame(tick);
}),frames);
async function shot(name) {
  await wait(4);
  await page.screenshot({path:path.join(out,name+'.png'),scale:'css'});
}
async function view(id) {
  assert.equal(await call('setView',id,true),true);
  await wait(9);
  assert.equal((await get()).view,id);
}
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
async function press(key,ms) {
  try {
    await page.keyboard.down(key);
    await sleep(ms);
  } finally {
    await page.keyboard.up(key);
  }
  await wait();
}
async function start(mobile=false) {
  const profile = mobile ? {width:390,height:844} : {width:1440,height:900};
  page = await browser.newPage({viewport:profile,hasTouch:mobile,isMobile:mobile,
    deviceScaleFactor:mobile ? 2 : 1,acceptDownloads:true});
  const collect = e => {
    const msg = String(e.message || e).slice(0,1600);
    if (summary.errors.length < 8) summary.errors.push(msg);
  };
  page.on('pageerror',collect);
  page.on('console',m => {if(m.type()==='error') collect(m.text());});
  page.on('response',response => {if(response.status()>=400) collect(response.status()+' '+response.url());});
  const started=performance.now();
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => window.__campusApp || document.querySelector('#loading-step')?.textContent.includes('失败'),null,{timeout:120000});
  assert(await page.evaluate(() => !!window.__campusApp), 'Application did not start');
  summary[mobile?'touchReadyMs':'desktopReadyMs']=Math.round(performance.now()-started);
  await page.waitForSelector('#loading',{state:'detached'});
  assert.equal((await get()).mode,'orbit');
}
async function measure(name) {
  await sleep(360);
  const fps = await page.evaluate(() => new Promise(resolve => {
    let previous, elapsed=0;
    const frameTimes=[];
    const sample = stamp => {
      if(previous) {frameTimes.push(stamp-previous); elapsed+=stamp-previous;}
      previous=stamp;
      if(elapsed<1150) return requestAnimationFrame(sample);
      frameTimes.sort((a,b)=>a-b);
      resolve({framesPerSecond:+(frameTimes.length*1000/elapsed).toFixed(1),p95ms:+frameTimes[Math.floor(frameTimes.length*.95)].toFixed(2)});
    };
    requestAnimationFrame(sample);
  }));
  const {drawCalls,triangles,detail,world}=await stats();
  assert(drawCalls>0 && triangles>1000);
  summary.renders[name]={...fps,drawCalls,triangles,tier:detail.tier,nearInstances:detail.nearCount,
    shadowCenter:world.shadowCenter,shadowRadius:world.shadowRadius};
  console.log(name,JSON.stringify(summary.renders[name]));
}
async function checkLabels(requireLabel=false) {
  const result=await page.evaluate(() => {
    const placed=[];
    for(const el of document.querySelectorAll('#labels-layer button')) {
      const r=el.getBoundingClientRect();
      if(!r.width)continue;
      if(r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight)return el.textContent+' clipped';
      if(placed.some(p=>p.left<r.right&&p.right>r.left&&p.top<r.bottom&&p.bottom>r.top))return el.textContent+' overlapping';
      placed.push(r);
    }
    return placed.length;
  });
  assert.equal(typeof result,'number',String(result));
  if(requireLabel)assert(result>0);
}
async function navReady() {
  await page.waitForFunction(() => ['following','unreachable','arrived'].includes(window.__campusApp.getState().navigation.status),null,{timeout:16000});
  const state=await get();
  assert.equal(state.navigation.status,'following');
  return state.navigation;
}
async function choose(name,id,action=click) {
  await action('#btn-places');
  await page.locator('#place-search').fill(name);
  await action('#views-bar [data-view="'+id+'"]');
  assert.equal((await get()).place,id);
}
async function reportVisible(selector) {
  const el=page.locator(selector);
  const box=await el.boundingBox();
  const {width,height}=page.viewportSize();
  const viewport=await page.evaluate(()=>[innerWidth,innerHeight,visualViewport.scale,document.getElementById('scene-canvas').clientWidth]);
  assert.deepEqual(viewport,[width,height,1,width],'resizing must not zoom or clip the canvas');
  assert(box && box.x>=-1 && box.y>=-1 && box.x+box.width<=width+1 && box.y+box.height<=height+1,
    selector+' exceeds viewport '+JSON.stringify(box));
}

async function checkStreetDetails(){
  const {vehicles,gateTrees,doors}=await page.evaluate(()=>{
    const {scene,modelRoot}=window.__campusApp;
    const vehicles=[],gateTrees=[];
    const tmp=scene.matrixWorld.clone();
    modelRoot.traverse(o=>{
      const car=o.name.startsWith('停放轿车 · 车身');
      if(!o.isInstancedMesh||(!car&&!o.name.startsWith('停放单车 · 车架')))return;
      for(let i=0;i<o.count;i++){
        o.getMatrixAt(i,tmp);
        const e=tmp.premultiply(o.matrixWorld).elements;
        const angle=Math.atan2(-e[2],e[0]),c=Math.cos(angle),s=Math.sin(angle);
        vehicles.push({car,x:e[12],z:e[14],ux:c,uz:-s,vx:s,vz:c,halfX:car?1.04:.34,halfZ:car?2.28:.89});
      }
    });
    for(const o of [scene.getObjectByName('近郊树干'),modelRoot.getObjectByName('校园植被').children[0]]){
      for(let i=0;i<o.count;i++){
        o.getMatrixAt(i,tmp);
        const e=tmp.premultiply(o.matrixWorld).elements,dx=e[12]-240,dz=e[14]-846.5;
        if(Math.abs(dx*Math.cos(.16)-dz*Math.sin(.16))<16.1&&
          Math.abs(dx*Math.sin(.16)+dz*Math.cos(.16)-47)<7.3)gateTrees.push([e[12],e[14]]);
      }
    }
    const doors=modelRoot.getObjectByName('杜厦图书馆 · 入口').children.filter(o=>o.geometry.type==='PlaneGeometry').length;
    return {vehicles,gateTrees,doors};
  });
  let clearance=Infinity;
  for(const [i,v] of vehicles.entries()){
    for(let j=0;j<i;j++)assert(!overlapsParking(v,vehicles[j]),'parking overlap '+i+' / '+j);
    const dx=v.x+235.8,dz=v.z-626.7;
    clearance=Math.min(clearance,Math.hypot(Math.max(0,Math.abs(dx*v.ux+dz*v.uz)-v.halfX),
      Math.max(0,Math.abs(dx*v.vx+dz*v.vz)-v.halfZ)));
  }
  assert(clearance>=11);
  assert.deepEqual(gateTrees,[]);
  assert.equal(doors,3);
  const cars=vehicles.filter(v=>v.car).length,bikes=vehicles.length-cars;
  assert(cars>130&&bikes>290);
  for(const x of PARK_X){
    const [cx,cz]=atSquare(QUAY,x,PARK_Z);
    assert(vehicles.some(v=>v.car&&Math.hypot(cx-v.x,cz-v.z)<.01),'missing quay bay '+x);
  }
  summary.street={cars,bikes,quay:PARK_X.length,clearance:+clearance.toFixed(2),gateTrees:gateTrees.length,doors};
  console.log('street',summary.street);
}

async function checkSculpture(id) {
  await wait(7);
  const result=await page.evaluate(id=>{
    const app=window.__campusApp;
    const {group,meta}=app.landmarks.find(l=>l.meta.id===id);
    const v=app.camera.position.clone();
    const focus=meta.target.clone().project(app.camera);
    const target=[(focus.x+1)*innerWidth/2,(1-focus.y)*innerHeight/2];
    const bounds=[Infinity,Infinity,-Infinity,-Infinity];
    group.traverse(o=>{
      if(!o.isMesh)return;
      const attr=o.geometry.attributes.position;
      for(let i=0;i<attr.count;i++){
        v.fromBufferAttribute(attr,i).applyMatrix4(o.matrixWorld).project(app.camera);
        const x=(1+v.x)*innerWidth/2,y=(1-v.y)*innerHeight/2;
        bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
        bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
      }
    });
    const overlap=[];
    for(const el of document.querySelectorAll('#dock,#place-card,#map-shell,#identity,.tools,#joystick,#touch-actions button,.map-label')){
      const r=el.getBoundingClientRect();
      if(r.width&&r.height&&r.left<bounds[2]&&r.right>bounds[0]&&r.top<bounds[3]&&r.bottom>bounds[1])
        overlap.push(el.id||el.innerText||el.className);
    }
    const fits=bounds[0]>=0&&bounds[1]>=0&&bounds[2]<=innerWidth&&bounds[3]<=innerHeight;
    return {id,mode:app.getState().mode,card:app.getState().place,screen:[innerWidth,innerHeight],bounds:bounds.map(Math.round),fits,overlap,target};
  },id);
  console.log('framing',result.screen.join('x'),id,result.mode,JSON.stringify(result.bounds),result.overlap);
  assert(result.fits&&!result.overlap.length,JSON.stringify(result));
  (summary.framing??=[]).push(result);
  return result.target;
}

async function artwork() {
  await call('setOptions',{hour:10+20/60,cycle:false,season:'summer',weather:'clear',quality:'high'});
  await view('southgate');
  await choose('闯的雕像','chuang');
  await page.waitForFunction(()=>!window.__campusApp.getState().flight);
  await checkSculpture('chuang');
  await shot('27-chuang-card');
  await page.keyboard.press('Escape');
  assert.equal((await get()).place,null);
  await shot('28-chuang');
  await measure('chuang');
  await click('#btn-places');
  for(const alias of ['闯','“闯”雕塑','《闯》','门门过','chuang']){
    await page.locator('#place-search').fill(alias);
    assert.equal(await page.locator('#views-bar button').count(),1,alias+' must be unambiguous');
    assert.equal(await page.locator('#views-bar button').getAttribute('data-view'),'chuang');
  }
  await click('#close-drawer');
  const sides=[];
  for(const quality of ['low','medium','high']){
    await call('setOptions',{quality});await wait(7);
    sides.push(await page.evaluate(()=>window.__campusApp.modelRoot.getObjectByName('闯 · 跨步推门').material.envMap.image[0].width));
  }
  assert.deepEqual(sides,[256,512,1024]);
  await call('setOptions',{hour:20.2});
  await shot('29-chuang-night');
  await call('setOptions',{hour:14.2});
  await view('ding');
  await checkSculpture('ding');
  await shot('30-ding');
  const seal=await page.evaluate(()=>{
    const g=window.__campusApp.modelRoot.getObjectByName('方座正面 · 四组浅浮雕').geometry;
    const pos=g.attributes.position, hits=[0,0,0,0];
    for(let i=0;i<pos.count;i++){
      if(pos.getZ(i)<=1.675)continue;
      const x=pos.getX(i);
      hits[x<-.96?0:x<0?1:x<.96?2:3]++;
    }
    return hits;
  });
  assert(seal.every(n=>n>80),'missing raised strokes on the front of the bronze pedestal');
  summary.pedestalVertices=seal;
  await call('setMode','walk');
  await checkSculpture('ding');
  assert.equal(await call('navigateTo','chuang'),true);
  const nav=await navReady();
  assert(Math.hypot(nav.end[0]+235.8,nav.end[1]-626.7)<6);
  await call('cancelNav');
  await view('chuang');
  await call('setMode','walk');
  await checkSculpture('chuang');
  await sleep(3300);
  await shot('31-chuang-eye');
  await press('w',1600);
  const approach=(await get()).player;
  assert(Math.hypot(approach.x+235.8,approach.z-626.7)>=1.18,'cannot enter the plinth');
  await call('setCamera',[-320,13,-430],[-320,12,-448]);
  await call('setMode','fly');
  const recovery=(await get()).player.y;
  assert(Math.abs(recovery-20.89)<.02,'fly must escape an embedded start');
  await press('Control',420);
  assert(Math.abs((await get()).player.y-20.89)<.02,'descent through the roof');
  await call('setCamera',[-235.8,12,626.7],[-235.8,11,610.7]);
  await call('setMode','fly');
  await press('Control',830);
  const stop=(await get()).player.y;
  assert(Math.abs(stop-6.128)<.015,'descent through the sculpture');
  summary.sculpture={sides,roof:recovery,flightStop:stop,routeLength:Math.round(nav.remaining)};
  await call('setOptions',{hour:10+20/60,quality:'auto'});
  await view('eryuan');await shot('32-eryuan');
  assert(!await page.locator('#toast').isVisible(),'flight hint remained after switching to a landmark');
  await call('setLabelsVisible',false);
  for(const [name,position,target] of [
    ['33-flag-square',[189.6,12.4,531],[182.8,12.5,485.55]],
    ['36-gate-flowers',[252,12,920],[247,0,893]],
    ['37-library-steps',[185,47,430],[184.9,0,429]],
    ['38-library-doors',[178,3.14,449],[178,3.05,412]],
    ['39-chuang-side',[-244.7,2.9,626.4],[-235.8,3,626.7]],
    ['40-gym-south',[-229,13.6,662],[-220,10.7,610]],
  ]){
    await call('setCamera',position,target);
    await shot(name);
  }
  await view('fang');await shot('41-gym-entrance');
  const y=await page.evaluate(()=>window.__campusApp.landmarks.find(l=>l.meta.id==='ding').group.position.y);
  await call('setOptions',{hour:14.2});
  await call('setCamera',[195.79,y+.81,570.31],[195.257,y+.47,567.05]);
  await shot('42-ding-relief');
  await call('setOptions',{hour:10+20/60});
  await call('setLabelsVisible',true);
}

async function mobileArt(){
  await call('setOptions',{hour:10+20/60,cycle:false,season:'summer',weather:'clear'});
  for(const [w,h] of [[390,844],[375,667],[844,390],[320,568]]){
    await page.setViewportSize({width:w,height:h});
    for(const id of ['chuang','ding']){
      await view(id);
      const point=await page.evaluate(id=>{
        const a=window.__campusApp,p=a.landmarks.find(l=>l.meta.id===id).meta.target.clone().project(a.camera);
        return [(p.x+1)*innerWidth/2,(1-p.y)*innerHeight/2];
      },id);
      await page.touchscreen.tap(...point);
      await wait(4);
      assert.equal((await get()).place,id,'direct tap on '+id);
      await checkSculpture(id);
      if(w===390||w===844)await shot('34-'+id+'-'+w);
      await tap('#btn-place-focus');
      await checkSculpture(id);
      if(id==='chuang'&&w===390)await shot('35-walk-chuang-390');
    }
  }
}

async function desktop() {
  await start();
  const initial=await stats();
  assert((await get()).hero);
  assert.equal(initial.landmarks,15);
  assert(initial.trees>4000&&initial.detail.batches>=8);
  assert.equal(initial.life.sound.context,'idle');
  const counts=await page.evaluate(() => {
    const a=window.__campusApp;
    const gl=a.renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info');
    return {gpu:info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):'unavailable',
      viewpoints:a.viewpoints.map(v=>v.id),roads:a.data.roads.length,buildings:a.data.buildings.length};
  });
  assert.equal(counts.buildings,initial.genericBuildings);
  assert.equal(counts.roads,initial.roads);
  assert.equal(counts.viewpoints.length,20);
  assert(counts.viewpoints.includes('chuang')&&counts.viewpoints.includes('ding'));
  summary.campus={...counts,trees:initial.trees,landmarks:initial.landmarks,agents:initial.life.totalAgents};
  await checkLabels(true);
  await shot('01-home');
  await click('#dock [data-mode="orbit"]');
  await page.waitForFunction(()=>!window.__campusApp.getState().flight);
  assert(!(await get()).hero);
  await checkLabels(true);
  await measure('overview');
  await shot('02-overview');
  assert(summary.renders.overview.triangles<2000000);
  await choose('图书馆','duxia');
  assert.match(await page.locator('#place-title').innerText(),/杜厦/);
  await page.waitForFunction(()=>!window.__campusApp.getState().flight);
  await shot('03-library-card');
  await click('#btn-place-close');
  await measure('library');
  await shot('04-library');
  const st=await stats();
  assert(st.detail.nearCount>0);
  assert(st.life.walkers>0&&st.life.shuttles.length===2);
  assert(st.world.shadowRadius<summary.renders.overview.shadowRadius);
  assert(Math.abs(st.world.shadowCenter[0]-summary.renders.overview.shadowCenter[0])>100);
  await click('#btn-places');
  await page.locator('#place-search').fill('');
  await click('[data-filter=inside]');
  assert.equal(await page.locator('#views-bar button').count(),5);
  await click('[data-filter=all]');
  await page.locator('#place-search').fill('藜照湖');
  await page.locator('#place-search').press('Enter');
  assert.equal((await get()).place,'lake');
  assert.match(await page.locator('#place-desc').innerText(),/湖岸/);
  await page.waitForFunction(()=>!window.__campusApp.getState().flight);
  await click('#btn-place-close');
  await page.waitForFunction(()=>window.__campusApp.getStats().reflection.surfaces.lake.intensity>0);
  await shot('05-lake');
  summary.water=(await stats()).reflection;
  await click('#btn-time');
  await click('[data-season=autumn]');
  await click('[data-light=dusk]');
  await click('[data-weather=rain]');
  await wait();
  assert.equal((await get()).season,'autumn');
  assert.equal((await stats()).life.weather,'rain');
  assert((await stats()).world.particleCount>0);
  await click('#close-drawer');
  await sleep(460);
  await shot('06-autumn-rain');
  await click('#btn-time');
  await click('[data-weather=clear]');
  await click('#clock-cycle');
  const clock=(await get()).hour;
  await sleep(550);
  assert((await get()).hour>clock);
  await click('[data-light=night]');
  assert(!(await get()).cycle);
  await click('#close-drawer');
  await view('duxia');
  assert((await stats()).world.night>.95);
  await measure('night');
  await shot('07-night');
  await view('southgate');
  await call('setOptions',{hour:11,weather:'snow',season:'winter'});
  await wait();
  await shot('08-winter');
  await call('setOptions',{season:'spring',weather:'clear'});
  await shot('09-spring');
  await call('setOptions',{hour:10+20/60,season:'summer'});
  await click('#btn-settings');
  await click('#btn-labels');
  await wait();
  assert.equal(await page.locator('#labels-layer').isVisible(),false);
  await click('#btn-labels');
  await click('#btn-sound');
  await page.waitForFunction(()=>window.__campusApp.getStats().life.sound.ready,null,{timeout:15000});
  await click('[data-quality=low]');
  await wait();
  assert.equal((await stats()).detail.tier,'low');
  assert.equal((await stats()).reflection.status,'low');
  await click('[data-quality=medium]');
  await wait();
  assert.equal((await stats()).detail.tier,'medium');
  await click('[data-quality=auto]');
  const png=page.waitForEvent('download',{timeout:30000});
  await click('#btn-shot');
  const file=await png;
  assert(file.suggestedFilename().endsWith('.png'));
  const pngName=path.join(out,'10-clean-capture.png');
  await file.saveAs(pngName);
  assert(fs.readFileSync(pngName).readUInt32BE(16)>=1920);
  await click('#close-drawer');
  await click('#btn-tour');
  assert((await get()).touring);
  await page.waitForFunction(()=>window.__campusApp.getState().view==='eryuan',null,{timeout:19000});
  await page.mouse.move(515,325);
  await page.mouse.down();
  await page.mouse.move(631,357,{steps:6});
  await page.mouse.up();
  assert(!(await get()).touring&&!(await get()).flight);
  // Search and navigate from the initial spawn, before any ground teleport.
  await choose('library','duxia');
  await click('#btn-place-nav');
  const nav=await navReady();
  assert.equal(nav.mode,'walk');
  assert(nav.remaining>400&&nav.remaining<570);
  const origin=(await get()).player;
  await page.waitForFunction(()=>window.__campusApp.getStats().life.sound.sources>0);
  summary.sound=(await stats()).life.sound;
  await press('w',830);
  let state=await get();
  assert(distance(state.player,origin)>1&&state.navigation.remaining<nav.remaining);
  summary.navigation={length:Math.round(nav.remaining),steps:nav.points.length,walked:distance(state.player,origin)};
  await shot('11-navigation');
  await page.keyboard.press('m');
  assert((await get()).map);
  await shot('12-route-map');
  await page.keyboard.press('Escape');
  await click('#dock [data-mode=bike]');
  await page.waitForFunction(()=>window.__campusApp.getState().navigation.mode==='bike');
  assert.equal((await navReady()).mode,'bike');
  await click('#btn-nav-cancel');
  assert.equal((await get()).navigation.status,'idle');
  await press('w',750);
  assert((await get()).player.speed>.2,'bike must coast');
  await press('Space',620);
  assert((await get()).player.speed<.12,'braking');
  await click('#dock [data-mode=fly]');
  const y=(await get()).player.y;
  await press('Space',600);
  assert((await get()).player.y>y+7);
  await press('Control',260);
  await shot('13-flight');
  await view('weihua');
  await wait(25);
  assert((await stats()).life.runners>0);
  await shot('14-track');
  let hotspots=0;
  for(const id of (await get()).room.availableIds) {
    await view(id);
    await click('#dock [data-mode=walk]');
    await wait(6);
    const outside=await get();
    assert.match(outside.interaction,/进入/,id+' entrance');
    await page.keyboard.press('e');
    await wait(6);
    const interior=await get();
    assert.equal(interior.room.activeId,id);
    assert.equal(interior.mode,'inside');
    assert((await stats()).life.sound.muted);
    assert.equal((await stats()).reflection.status,'indoors');
    await shot('15-inside-'+id);
    await press('w',440);
    assert(distance(interior.player,(await get()).player)>.35);
    summary.rooms.push({id,hotspots:interior.room.hotspots.length,colliders:interior.room.collisionCount});
    hotspots+=interior.room.hotspots.length;
    if(id==='duxia'){
      await press('a',500);
      await page.waitForFunction(()=>window.__campusApp.getState().interaction.includes('桌灯'),null,{timeout:3500});
      await page.keyboard.press('e');
      assert.match(await page.locator('#toast').innerText(),/灯/);
      await shot('16-reading-lamp');
    }
    await click('#btn-exit-room');
    await wait();
    assert.equal((await get()).mode,'walk');
    assert(distance(outside.player,(await get()).player)<.1);
  }
  assert.equal(hotspots,12);
  await call('setSound',false);
  await view('overview');
  for(const id of counts.viewpoints) {
    await view(id);
    await checkLabels();
  }
  await checkStreetDetails();
  await artwork();
  await page.setViewportSize({width:1024,height:710});
  await checkLabels();
  await click('#btn-places');
  await page.locator('#place-search').fill('不存在的校内地点');
  assert.equal(await page.locator('#views-bar button').count(),0);
  await page.locator('#place-search').fill('宿舍');
  const dormCount=await page.locator('#views-bar button').count();
  console.log('dormitories',dormCount);
  assert(dormCount>0);
  await page.locator('#views-bar button').first().click();
  assert((await get()).place);
  await click('#btn-place-focus');
  await wait();
  assert.equal((await get()).mode,'walk');
  if(process.argv.includes('--export')) {
    // Export while indoors at night, then ensure runtime effects stayed out.
    await call('setOptions',{hour:22,weather:'snow',season:'winter',quality:'low'});
    await call('enterRoom','duxia');
    await click('#btn-settings');
    const pending=page.waitForEvent('download',{timeout:120000});
    await click('#btn-export');
    const exported=await pending;
    const dest=path.join(out,exported.suggestedFilename());
    await exported.saveAs(dest);
    const buffer=fs.readFileSync(dest);
    assert.equal(buffer.toString('ascii',0,4),'glTF');
    assert.equal(buffer.readUInt32LE(8),buffer.byteLength);
    assert(buffer.byteLength<70000000);
    const gltf=JSON.parse(buffer.toString('utf8',20,20+buffer.readUInt32LE(12)));
    const names=gltf.nodes.map(n=>n.name||'').join(' ');
    assert(names.includes('校园植被')&&names.includes('杜厦图书馆'));
    for(const name of ['《闯》雕塑','镜面门框 · 裂开的横梁','闯 · 跨步推门','深圳市南京大学校友会','南京大学鼎','双立耳与夔龙纹带','国旗广场','南门校庆花坛 · 1902—2022','杜厦图书馆 · 入口','停放单车 · 车架','火立方 · 朱红竖向铝格栅','体育馆门厅 · 台基','方座正面 · 四组浅浮雕','方座圆徽 · 钩连纹'])
      assert(names.includes(name),'missing exported mesh '+name);
    const mirror=gltf.nodes.find(n=>n.name==='镜面门框 · 裂开的横梁');
    const silver=gltf.materials[gltf.meshes[mirror.mesh].primitives[0].material].pbrMetallicRoughness;
    assert(silver.metallicFactor>.5&&silver.metallicFactor<.8,'static mirror must remain legible without IBL');
    const figure=gltf.nodes.find(n=>n.name==='闯 · 跨步推门');
    const prim=gltf.meshes[figure.mesh].primitives[0];
    assert.equal(gltf.accessors[prim.attributes.POSITION].count,57600);
    assert(gltf.accessors[prim.indices].count>300000);
    assert(!/天穹|步行导航|天气粒子|分区细节|校园生活|室内布局/.test(names));
    assert(gltf.extensionsUsed.includes('EXT_mesh_gpu_instancing'));
    summary.export={bytes:buffer.length,meshes:gltf.meshes.length,nodes:gltf.nodes.length,textures:gltf.images.length,mirrorMetalness:silver.metallicFactor};
    console.log('export',summary.export);
  }
  await page.close();
}

async function mobile() {
  await start(true);
  await checkLabels(true);
  assert.equal((await stats()).detail.tier,'medium');
  for(const selector of ['#identity','.tools','#dock','#map-shell'])await reportVisible(selector);
  await shot('20-touch-home');
  await tap('#dock [data-mode=walk]');
  await wait();
  await reportVisible('#joystick');
  const session=await page.context().newCDPSession(page);
  const touch=(type,points=[])=>session.send('Input.dispatchTouchEvent',{type,touchPoints:points});
  const center=async(selector,id=1)=>{
    const b=await page.locator(selector).boundingBox();
    assert(b,'missing '+selector);
    return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2),id};
  };
  const hold=async (selector,ms)=>{
    await touch('touchStart',[await center(selector)]);
    await sleep(ms);
    await touch('touchEnd');
    await wait();
  };
  const origin=(await get()).player;
  const j=await center('#joystick');
  const stick={...j,y:j.y-39};
  const look={x:294,y:355,id:2};
  await touch('touchStart',[j]);
  await touch('touchMove',[stick]);
  await touch('touchStart',[stick,look]);
  await touch('touchMove',[stick,{...look,x:341}]);
  await sleep(550);
  await touch('touchEnd');
  await wait();
  const moved=(await get()).player;
  assert(distance(origin,moved)>.45,'left joystick');
  assert(Math.abs(origin.yaw-moved.yaw)>.08,'simultaneous touch look');
  assert.equal(moved.speed,0,'touch release');
  await choose('杜厦','duxia',tap);
  assert(!(await page.locator('#joystick').isVisible()));
  await reportVisible('#place-card');
  await tap('#btn-place-nav');
  await navReady();
  await wait();
  await reportVisible('#nav-status');
  await reportVisible('#map-shell');
  await shot('21-touch-route');
  await tap('#map-toggle');
  assert((await get()).map);
  assert(!(await page.locator('#joystick').isVisible()));
  const r=await page.locator('#minimap').boundingBox();
  await page.touchscreen.tap(r.x+r.width*(.5+321/2130),r.y+r.height*(.5+403/2130));
  assert.match(await page.locator('#map-extras span').innerText(),/藜照湖/);
  await shot('22-touch-map');
  await tap('#btn-map-route');
  assert.equal((await navReady()).name,'藜照湖');
  await tap('#btn-nav-cancel');
  await choose('图书馆','duxia',tap);
  await tap('#btn-place-focus');
  await wait();
  await reportVisible('#interact');
  await shot('23-touch-entrance');
  await tap('#interact');
  assert.equal((await get()).mode,'inside');
  await reportVisible('#room-bar');
  await shot('24-touch-reading-room');
  await tap('#btn-exit-room');
  await tap('#dock [data-mode=fly]');
  const y=(await get()).player.y;
  await hold('[data-hold=up]',540);
  assert((await get()).player.y>y+5);
  await page.setViewportSize({width:844,height:390});
  await wait(8);
  for(const selector of ['#dock','#joystick','#touch-actions','.tools'])await reportVisible(selector);
  await shot('25-touch-landscape');
  await tap('#btn-time');
  await reportVisible('#drawer');
  await tap('button[data-season=winter]');
  await tap('button[data-weather=snow]');
  assert.equal((await get()).weather,'snow');
  await tap('#close-drawer');
  await tap('#dock [data-mode=orbit]');
  await view('southgate');
  await page.setViewportSize({width:320,height:568});
  await wait(6);
  for(const selector of ['#dock','#identity','.tools'])await reportVisible(selector);
  await checkLabels();
  await tap('#btn-places');
  await reportVisible('#drawer');
  await tap('#close-drawer');
  await shot('26-small-phone');
  await mobileArt();
  summary.touch={twoFingers:true,travelMetres:distance(origin,moved),yawChange:moved.yaw-origin.yaw,mapDestination:'藜照湖'};
  await page.close();
}
try {
  const exe=[process.env.CHROME_BIN,'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium'].find(f=>f&&fs.existsSync(f));
  assert(exe,'Set CHROME_BIN to a local Chromium executable');
  browser=await chromium.launch({executablePath:exe,headless:true,args:['--use-gl=angle','--use-angle=default','--ignore-gpu-blocklist']});
  await desktop();
  await mobile();
  assert.deepEqual(summary.errors,[]);
  summary.passed=true;
  console.log('Round 4–8 browser tests passed.');
} catch(error) {
  summary.passed=false;
  summary.failure=String(error.stack||error);
  if(page&&!page.isClosed())await page.screenshot({path:path.join(out,'failure.png'),scale:'css'}).catch(()=>{});
  if(summary.errors.length)console.log(summary.errors);
  throw error;
} finally {
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(summary,null,2)+'\n');
  await browser?.close();
  server.close();
}
