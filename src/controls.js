import * as THREE from 'three';

const $ = id => document.getElementById(id);
const MOVE = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight',
  'ShiftLeft','ShiftRight','Space','ControlLeft','ControlRight','KeyQ','KeyR']);
const clamp=THREE.MathUtils.clamp;

export function createInput({camera,renderer,controls,landmarks,campus,mode,paused,look,escape,interact,toggleMap,manual,select}) {
  const canvas=renderer.domElement;
  const keys=new Set(), held=new Map();
  const stick={x:0,y:0,id:null},joy=$('joystick');
  const tip=$('hover-tip');
  let pointer=null,hover=null,lastHover=0;
  function clearStick(){
    stick.id=null;stick.x=stick.y=0;
    joy.firstElementChild.style.transform='';
  }
  function reset() {
    keys.clear();
    pointer=hover=null;
    tip.classList.add('hidden');
    clearStick();
    for(const el of held.values()) el.classList.remove('held');
    held.clear();
  }
  window.addEventListener('blur',reset);
  document.addEventListener('visibilitychange',reset);
  window.addEventListener('keydown',e=>{
    if(e.isComposing||e.metaKey||e.altKey)return;
    if(e.code==='Escape'){escape();reset();return;}
    if(e.target.matches('input,textarea,select,[contenteditable]'))return;
    if(e.code==='KeyM'&&!e.repeat&&mode()!=='inside'){toggleMap();return;}
    if(paused())return;
    if(e.code==='KeyE'&&!e.repeat){interact();return;}
    if(!MOVE.has(e.code))return;
    if(e.ctrlKey&&!e.code.startsWith('Control')&&mode()!=='fly')return;
    if(e.code==='Space'&&e.target.closest('button')&&e.target.matches(':focus-visible')&&mode()!=='bike'&&mode()!=='fly')return;
    e.preventDefault();
    keys.add(e.code);manual();
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));

  function moveStick(e) {
    if(stick.id!==e.pointerId) return;
    const r=joy.getBoundingClientRect(), size=r.width*.35;
    let x=e.clientX-(r.x+r.width/2),y=e.clientY-(r.y+r.height/2);
    const m=Math.max(size,Math.hypot(x,y));
    stick.x=x/m;stick.y=y/m;
    joy.firstElementChild.style.transform='translate('+(stick.x*size)+'px,'+(stick.y*size)+'px)';
  }
  joy.onpointerdown=e=>{
    if(paused()||stick.id!==null)return;
    e.preventDefault();joy.setPointerCapture(e.pointerId);
    stick.id=e.pointerId;moveStick(e);manual();
  };
  joy.onpointermove=moveStick;
  joy.onpointercancel=joy.onpointerup=joy.onlostpointercapture=e=>{if(e.pointerId===stick.id)clearStick();};
  for (const b of document.querySelectorAll('[data-hold]')) {
    b.onpointerdown=e=>{
      if(paused())return;
      e.preventDefault();b.setPointerCapture(e.pointerId);
      held.set(e.pointerId,b);b.classList.add('held');manual();
    };
    b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>{held.delete(e.pointerId);b.classList.remove('held');};
  }

  // Off-scene picking proxies keep clicks independent of the render LOD.
  const boxes=[...campus.hitBoxes];
  for(const {group,meta} of landmarks) {
    const bounds=new THREE.Box3().setFromObject(group);
    const dims=bounds.getSize(new THREE.Vector3()).max(new THREE.Vector3(6,6,6));
    const hit=new THREE.Mesh(new THREE.BoxGeometry(dims.x,dims.y,dims.z),new THREE.MeshBasicMaterial());
    bounds.getCenter(hit.position);
    hit.userData={id:meta.id,name:meta.name};
    boxes.push(hit);
  }
  const occluders=[];
  for (const o of boxes) {
    o.updateMatrixWorld(true);
    if(['eryuan','southgate','westgate','xiangxuehai'].includes(o.userData.id))continue;
    o.geometry.computeBoundingBox();
    occluders.push({id:o.userData.id,box:o.geometry.boundingBox,inverse:o.matrixWorld.clone().invert()});
  }
  const ray=new THREE.Ray(),localRay=new THREE.Ray(),point=new THREE.Vector3();
  // Project into the rotated proxy's local coordinates. A label across a
  // courtyard must not appear on the nearer facade. No render readback needed.
  function occluded(id,anchor,distance){
    ray.origin.copy(camera.position);
    ray.direction.subVectors(anchor,camera.position).normalize();
    for(const o of occluders){
      if(o.id===id)continue;
      localRay.copy(ray).applyMatrix4(o.inverse);
      if(!localRay.intersectBox(o.box,point))continue;
      const at=point.distanceTo(localRay.origin);
      if(at>1 && at<distance-3)return true;
    }
    return false;
  }
  const caster=new THREE.Raycaster(),cursor=new THREE.Vector2();
  function pick(x,y) {
    cursor.set(x/innerWidth*2-1,-y/innerHeight*2+1);
    caster.setFromCamera(cursor,camera);
    return caster.intersectObjects(boxes,false)[0]?.object.userData;
  }
  controls.addEventListener('start',manual);
  canvas.addEventListener('pointerdown',e=>{
    if(paused())return;
    tip.classList.add('hidden');hover=null;
    if(pointer){pointer.multi=true;return;}
    manual();
    if(e.button!==0)return;
    if(mode()!=='orbit')canvas.setPointerCapture(e.pointerId);
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY,moved:0};
  });
  canvas.addEventListener('pointermove',e=>{
    if(paused())return;
    if(!pointer) {
      if(mode()==='orbit'&&e.pointerType==='mouse'&&!e.buttons)hover={x:e.clientX,y:e.clientY};
      return;
    }
    if(pointer.id!==e.pointerId)return;
    const dx=e.clientX-pointer.x,dy=e.clientY-pointer.y;
    pointer.moved+=Math.hypot(dx,dy);
    pointer.x=e.clientX;pointer.y=e.clientY;
    if(mode()!=='orbit'){
      const rate=e.pointerType==='touch'?.0053:.0036;
      look(dx*rate,-dy*rate);
    }
  });
  canvas.addEventListener('pointerleave',()=>{hover=null;tip.classList.add('hidden');});
  canvas.addEventListener('pointerup',e=>{
    if(!pointer||pointer.id!==e.pointerId)return;
    const tap=!pointer.multi&&pointer.moved<7;
    pointer=null;
    if(paused()||!tap||mode()==='inside')return;
    if(mode()!=='orbit')return;
    const hit=pick(e.clientX,e.clientY);
    select(hit?.id||null,false);
  });
  canvas.addEventListener('dblclick',e=>{
    if(paused()||mode()!=='orbit')return;
    const hit=pick(e.clientX,e.clientY);
    if(hit?.id)select(hit.id,true);
  });
  canvas.addEventListener('pointercancel',()=>{pointer=null;});
  canvas.addEventListener('lostpointercapture',e=>{if(pointer?.id===e.pointerId)pointer=null;});
  function updateHover(){
    if(!hover||pointer||mode()!=='orbit'||paused()||performance.now()-lastHover<90)return;
    lastHover=performance.now();
    const hit=pick(hover.x,hover.y);
    tip.classList.toggle('hidden',!hit);
    canvas.style.cursor=hit?'pointer':'grab';
    if(!hit)return;
    if(tip.textContent!==hit.name)tip.textContent=hit.name;
    tip.style.left=Math.max(0,Math.min(innerWidth-tip.offsetWidth-22,hover.x))+'px';
    tip.style.top=Math.max(tip.offsetHeight+12,hover.y)+'px';
  }
  const down=(...k)=>k.some(code=>keys.has(code));
  function holding(action){
    for(const el of held.values())if(el.dataset.hold===action)return true;
    return false;
  }
  function sample() {
    if(paused())return {forward:0,right:0,up:0,brake:true,sprint:false};
    return {
      forward:clamp(+down('KeyW','ArrowUp')-down('KeyS','ArrowDown')-stick.y,-1,1),
      right:clamp(+down('KeyD','ArrowRight')-down('KeyA','ArrowLeft')+stick.x,-1,1),
      up:+(down('Space','KeyR')||holding('up'))-(down('ControlLeft','ControlRight','KeyQ')||holding('down')),
      sprint:down('ShiftLeft','ShiftRight')||holding('sprint'),
      brake:down('Space')||holding('brake'),
    };
  }
  return {sample,reset,updateHover,occluded};
}
