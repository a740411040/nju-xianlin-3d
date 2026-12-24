import * as THREE from 'three';
import { extrudeLocalXZ, mergeSafe, mulberry32, applyMeterUVs } from './utils.js';
import { chuangSite, PLAZA, PITS, BOLLARDS, WIDTH, DEPTH, YAW } from './chuangSite.js';

function flags(){
  const c=document.createElement('canvas');
  c.width=c.height=384;
  const ctx=c.getContext('2d'),rand=mulberry32(2012);
  ctx.fillStyle='#817e74';ctx.fillRect(0,0,384,384);
  for(let i=0;i<6;i++)for(let j=-1;j<4;j++){
    const x=j*96+(i%2)*48,y=i*64;
    const v=166+Math.floor(rand()*20);
    ctx.fillStyle='rgb('+(v+5)+','+(v+4)+','+v+')';
    ctx.fillRect(x+1,y+1,95,63);
    ctx.fillStyle='#ffffff40';ctx.fillRect(x+1,y+1,95,1.2);
    ctx.fillRect(x+1,y+1,1.1,63);
  }
  for(let i=0;i<19000;i++){
    ctx.fillStyle=rand()>.54?'#463b301a':'#fff9ec24';
    ctx.fillRect(rand()*384,rand()*384,rand()*2.2+.3,rand()*1.8+.3);
  }
  const tex=new THREE.CanvasTexture(c);
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.anisotropy=8;
  return new THREE.MeshStandardMaterial({map:tex,roughness:.82,bumpMap:tex,bumpScale:.012});
}

function apronShadow(site){
  // Soft contact under the two stone courses, including overcast weather.
  const c=document.createElement('canvas');
  c.width=256;c.height=128;
  const ctx=c.getContext('2d');
  ctx.fillStyle='black';ctx.shadowColor='#000';ctx.shadowBlur=13;
  ctx.fillRect(27,24,202,80);
  const mat=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(c),opacity:.59,transparent:true,depthWrite:false});
  const p=new THREE.Mesh(new THREE.PlaneGeometry(WIDTH*1.26,DEPTH*1.61),mat);
  p.rotation.set(-Math.PI/2,YAW,0,'YXZ');p.position.set(site.x,site.y+.002,site.z);
  p.name='台阶贴地阴影';
  return p;
}

export function buildForecourt(data,terrainHeight,M,placements){
  const site=chuangSite(data,terrainHeight);
  if(!site)return null;
  const group=new THREE.Group();
  group.name='体育馆南侧 · 林荫小广场';
  const {y}=site;
  function batch(name,parts,material,cast=true){
    const mesh=new THREE.Mesh(mergeSafe(parts),material);
    mesh.name=name;mesh.castShadow=cast;mesh.receiveShadow=true;
    group.add(mesh);
  }
  const pavement=extrudeLocalXZ(PLAZA,[],y-.6,.6);
  applyMeterUVs(pavement,3.6,3.6,3.6);
  const uv=pavement.attributes.uv;
  const c=Math.cos(.382),s=Math.sin(.382);
  for(let i=0;i<uv.count;i++){
    const a=uv.getX(i),b=uv.getY(i);
    uv.setXY(i,a*c-b*s,b*c+a*s);
  }
  batch('花岗岩铺地',[pavement],flags(),false);
  group.add(apronShadow(site));
  const curbs=[],soil=[],grates=[],dark=[],white=[],red=[];
  for(const [i,[x,z,scale]] of PITS.entries()){
    placements.push({x,z,y:y+.08,s:scale,tint:.15+i*.17,species:i%2?'fresh':'camphor',plaza:true});
    const ring=new THREE.LatheGeometry([[.76,0],[.89,0],[.89,.095],[.87,.118],[.78,.118],[.76,.09],[.76,0]]
      .map(a=>new THREE.Vector2(...a)),40).translate(x,y,z);
    curbs.push(ring);
    soil.push(new THREE.CircleGeometry(.78,40).rotateX(-Math.PI/2).translate(x,y+.037,z));
    for(let j=0;j<24;j++){
      const angle=j*Math.PI/12;
      const g=new THREE.RingGeometry(.42,.752,2,1,angle,.238);
      g.rotateX(-Math.PI/2);g.translate(x,y+.058,z);grates.push(g);
    }
  }
  batch('树池石圈',curbs,M.graniteDark);
  batch('树池土壤',soil,new THREE.MeshStandardMaterial({color:0x413426,roughness:1}),false);
  batch('树池铸铁箅',grates,new THREE.MeshStandardMaterial({color:0x383731,metalness:.47,roughness:.6}));
  for(const [x,z] of BOLLARDS){
    dark.push(new THREE.CylinderGeometry(.148,.158,.047,12).translate(x,y+.023,z),
      new THREE.CylinderGeometry(.063,.105,.53,12).translate(x,y+.308,z));
    const cylinder=(r,t)=>[r,.54*t+.049];
    for(let i=0;i<6;i++){
      const [r1,y1]=cylinder(.108-i*.007,i/6);
      const [r2,y2]=cylinder(.108-(i+1)*.007,(i+1)/6);
      const geo=new THREE.CylinderGeometry(r2,r1,y2-y1,16,1,true);
      const p=geo.attributes.position;
      for(let j=0;j<p.count;j++)p.setY(j,p.getY(j)+p.getX(j)*.42);
      geo.computeVertexNormals();geo.translate(x,y+(y1+y2)/2,z);
      (i%2?white:red).push(geo);
    }
    dark.push(new THREE.SphereGeometry(.069,12,6,0,Math.PI*2,0,Math.PI/2).translate(x,y+.578,z));
  }
  batch('停车区挡车柱',dark,new THREE.MeshStandardMaterial({color:0x29292a}));
  batch('反光带 · 白',white,new THREE.MeshStandardMaterial({color:0xeae9de,roughness:.34}));
  batch('反光带 · 红',red,new THREE.MeshStandardMaterial({color:0xb63128,roughness:.35}));
  return group;
}
