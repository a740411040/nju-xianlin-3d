import * as THREE from 'three';
import { mergeSafe } from './utils.js';

// In each landmark's local coordinates, the opening and its normal are taken
// from the actual entrance wall. The separate indoor scenes load on demand.
const entries = [
  ['duxia', '杜厦图书馆', 'LIBRARY', 3.45, 4.08, 26.55, 0, '#5c244b'],
  ['jingwen', '敬文学生活动中心', 'STUDENT CENTRE', -7.1, .40, 27.96, 0, '#1a5353'],
  ['canteen456', '四五六食堂', 'DINING HALL', -.8, 4.66, 15.16, 0, '#8a4130'],
  ['fang', '方肇周体育馆', 'SPORTS CENTRE', -148.59, 6.28, 549.81, 1.0647 + Math.PI, '#943337'],
  ['observatory', '左涤江天文台', 'OBSERVATORY', -12.07, .30, 4.83, Math.PI * .12, '#193d61'],
];

function drawDoor(ctx, index, name, subtitle, tint) {
  ctx.save();
  ctx.translate(index % 3 * 340, Math.floor(index / 3) * 280);
  const glass=ctx.createLinearGradient(0,46,40,280);
  for(const [stop,color] of [[0,'#162c37'],[.32,'#34545c'],[.6,'#769494'],[.61,'#647a79'],[1,'#283c48']])glass.addColorStop(stop,color);
  ctx.fillStyle=glass;
  ctx.fillRect(0,0,340,280);
  for(let i=0;i<10;i++){
    const x=11+i*34;
    ctx.fillStyle='#b2d8de23';
    ctx.fillRect(x,61,17,188);
    ctx.fillStyle='#ffe2ab';
    ctx.fillRect(x,60,18,3);
  }
  ctx.fillStyle='#fff3be33';
  ctx.beginPath();ctx.moveTo(201,48);ctx.lineTo(296,48);ctx.lineTo(132,280);ctx.lineTo(37,280);ctx.fill();
  ctx.fillStyle=name?tint:'#344b55';ctx.fillRect(0,0,340,50);
  ctx.fillStyle='#fff6da';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font='600 22px "Microsoft YaHei", sans-serif';
  ctx.fillText(name,170,18,300);
  ctx.font='600 10px Georgia';
  ctx.fillText(subtitle,170,37,310);
  ctx.fillStyle='#f3ecdbcb';ctx.fillRect(0,158,340,11);
  ctx.fillStyle=tint;
  ctx.font='bold 7px "Microsoft YaHei",sans-serif';
  for(const x of [39,124,216,301])ctx.fillText('南 京 大 学',x,163.5);
  ctx.restore();
}

export function addVenueDoors(landmarks,M) {
  const canvas=document.createElement('canvas');
  canvas.width=1020;canvas.height=560;
  const ctx=canvas.getContext('2d');
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=4;
  const glazing=new THREE.MeshStandardMaterial({map,emissiveMap:map,emissive:'#ffddb2',emissiveIntensity:.11,metalness:.09,roughness:.39});
  M.nightMaterials.push({mat:glazing,day:.11,night:1.32});
  const frame=new THREE.MeshStandardMaterial({color:'#c1c6c8',roughness:.41,metalness:.6});
  const bars=[];
  const box=(x,y,z,w,h,d)=>bars.push(new THREE.BoxGeometry(w,h,d).translate(x,y,z));
  for(const x of [-2.1,-1.105,0,1.105,2.1]) box(x,1.42,.081,.065,2.84,.14);
  for(const x of [-2.13,2.13])box(x,1.74,.075,.1,3.48,.15);
  for(const y of [.055,2.803,3.455])box(0,y,.08,4.31,.088,.16);
  box(0,3.51,.24,4.45,.085,.61);
  for(const x of [-.155,.155]){
    box(x,1.12,.23,.038,.68,.038);
    for(const y of [.82,1.42])box(x,y,.147,.038,.043,.16);
  }
  const metal=mergeSafe(bars);
  for(const [index,[id,name,en,x,y,z,yaw,tint]] of entries.entries()){
    const parent=landmarks.find(l=>l.meta.id===id)?.group;
    if(!parent)continue;
    drawDoor(ctx,index,name,en,tint);
    const entrance=new THREE.Group();
    entrance.name=name+' · 入口';
    entrance.rotation.y=yaw;
    entrance.position.set(x,y,z);
    // Use the sixth cell for the two unlettered bays of the library.
    // The signed right-hand door stays aligned with the actual trigger.
    if(id==='duxia')drawDoor(ctx,5,'','',tint);
    for(const offset of id==='duxia'?[-8.9,-4.45,0]:[0]){
      const cell=offset?5:index;
      const front=new THREE.PlaneGeometry(4.22,3.46).translate(offset,1.73,.042);
      const uv=front.attributes.uv;
      for(let i=0;i<uv.count;i++){
        uv.setXY(i,((cell%3)*340+1+uv.getX(i)*338)/1020,1-(Math.floor(cell/3)*280+279-uv.getY(i)*278)/560);
      }
      const panel=new THREE.Mesh(front,glazing);
      panel.receiveShadow=true;
      const trim=new THREE.Mesh(metal,frame);
      trim.position.x=offset;
      trim.castShadow=trim.receiveShadow=true;
      entrance.add(panel,trim);
    }
    parent.add(entrance);
  }
  map.needsUpdate=true;
}
