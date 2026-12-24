import * as THREE from 'three';
import { applyMeterUVs, mergeSafe, mulberry32 } from './utils.js';
import { FLAG_SQUARE, QUAY, PANEL_X, PANEL_Z, grade, atSquare } from './librarySite.js';

function piece(width,height,depth,x,y,z){
  return new THREE.BoxGeometry(width,height,depth).translate(x,y,z);
}
function solid(group,name,parts,material,tile){
  const geo=mergeSafe(parts);
  if(tile)applyMeterUVs(geo,tile,tile,tile);
  const mesh=new THREE.Mesh(geo,material);
  mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
  return mesh;
}

// Layout and wording of the two red display walls from lib_2.jpeg. The
// little line drawings along their bottom edge are drawn into the atlas.
function displayWalls(group){
  const canvas=document.createElement('canvas');
  canvas.width=1024;canvas.height=320;
  const ctx=canvas.getContext('2d');
  const paint=ctx.createLinearGradient(0,0,0,320);
  paint.addColorStop(0,'#b22b22');paint.addColorStop(.55,'#9e1617');paint.addColorStop(1,'#901715');
  ctx.fillStyle=paint;ctx.fillRect(0,0,1024,320);
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font='600 27px "Microsoft YaHei","Noto Sans CJK SC",sans-serif';
  const lines=[['在坚持立德树人、推动','科技自立自强上再创佳绩'],['在坚定文化自信、讲好','中国故事上争做表率']];
  const parts=[];
  PANEL_X.forEach((x,i)=>{
    const offset=512*i;
    ctx.fillStyle='#ffe1ac';
    lines[i].forEach((text,k)=>ctx.fillText(text,offset+256,81+82*k,458));
    ctx.strokeStyle='#ffb19790';ctx.lineWidth=1.3;
    for(let j=0;j<5;j++){
      const bx=offset+16+98*j,h=[36,43,60,51,36][j];
      ctx.strokeRect(bx,307-h,83,h);
      for(let a=0;a<7;a++)ctx.strokeRect(bx+6+a*10,313-h,5,h-12);
      ctx.beginPath();ctx.moveTo(bx-5,307-h);ctx.lineTo(bx+41,294-h);
      ctx.lineTo(bx+88,307-h);ctx.closePath();ctx.stroke();
    }
    const g=new THREE.PlaneGeometry(8.32,4.56).translate(x,2.29,PANEL_Z+.111);
    const uv=g.attributes.uv;
    for(let j=0;j<uv.count;j++)uv.setX(j,(uv.getX(j)+i)*.5);
    parts.push(g);
  });
  const tex=new THREE.CanvasTexture(canvas);
  tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=8;
  solid(group,'国旗广场 · 两侧红墙',PANEL_X.map(x=>piece(8.34,4.59,.22,x,2.295,PANEL_Z)),
    new THREE.MeshStandardMaterial({color:0x991d1a,roughness:.73}));
  solid(group,'红墙题字',parts,new THREE.MeshStandardMaterial({map:tex,roughness:.79}));
}

function flagPlatform(group,M){
  const stone=[],posts=[];
  stone.push(piece(4.9,.22,4.9,0,.11,0),piece(4.38,.42,4.4,0,.42,0),piece(4.48,.16,4.48,0,.68,0));
  for(let i=0;i<5;i++){
    const h=(i+1)*.152;
    stone.push(piece(1.94,h,.36,0,h/2,3.78-i*.34));
  }
  for(const side of [-1,1]){
    for(const z of [-2,0,2]){
      posts.push(piece(.19,1.15,.19,side*2,.76+.575,z));
      posts.push(new THREE.SphereGeometry(.134,10,6).translate(side*2,1.96,z));
    }
    for(const height of [1.11,1.65]){
      posts.push(piece(.12,.115,4,2*side,height,0));
      if(side===1)posts.push(piece(4,.115,.12,0,height,-2));
    }
    posts.push(piece(.19,1.04,.19,1.13*side,1.27,2.08));
    posts.push(piece(.26,.74,1.94,0,0,0).rotateX(.39).translate(1.13*side,.84,3.02));
  }
  solid(group,'汉白玉升旗台',stone,M.marbleWhite,2);
  solid(group,'旗台石栏',posts,M.marbleWhite);
  const shaft=new THREE.CylinderGeometry(.064,.151,25,16).translate(0,13.26,0);
  const cap=new THREE.SphereGeometry(.126,12,8).translate(0,25.77,0);
  const cleat=piece(.088,.28,.075,.154,2.34,0);
  solid(group,'旗杆',[shaft,cap,cleat],M.silverFin);
  const cloth=new THREE.PlaneGeometry(4.2,2.8,32,8);
  const p=cloth.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i)+2.1,y=p.getY(i),w=x/4.2;
    p.setXYZ(i,.08+x*.95,y-w*(.19+.09*Math.sin(2.2*x)),w*.34*Math.sin(x*2+y*.53));
  }
  cloth.computeVertexNormals();
  const flag=new THREE.Mesh(cloth,M.signMats.flag);
  flag.name='国旗';flag.position.y=24.1;flag.castShadow=true;group.add(flag);
}

function pavedArea(root,site,h,M,label){
  const g=new THREE.Group();
  g.name=label;g.position.set(site.x,grade(site,h),site.z);g.rotation.y=site.yaw;
  solid(g,label+' · 石材地坪',[piece(site.w,.57,site.d,0,-.285,0)],M.paving,5.6);
  root.add(g);
  return g;
}

export function buildLibrarySquare(M,terrainHeight,trees){
  const root=new THREE.Group();
  root.name='杜厦图书馆前两岸';
  const square=pavedArea(root,FLAG_SQUARE,terrainHeight,M,'国旗广场');
  const quay=pavedArea(root,QUAY,terrainHeight,M,'北岸停车区');
  flagPlatform(square,M);
  displayWalls(square);
  const marks=[];
  for(let i=-9;i<=9;i++)for(const side of i===0?[-1,1]:[Math.sign(i)]){
    marks.push(piece(.075,.008,4.9,(i+side*.5)*2.68,.005,-.57));
  }
  solid(quay,'停车位分隔线',marks,new THREE.MeshStandardMaterial({color:0xefece2,roughness:.84}));
  const random=mulberry32(1952);
  const plantings=[];
  for(const [site,depth,h] of [[FLAG_SQUARE,-4.06,1.07],[QUAY,2.79,.94]]){
    for(let i=-14;i<=14;i++){
      const [x,z]=atSquare(site,i*1.77,depth+.16*random());
      plantings.push([x,grade(site,terrainHeight),z,.88+random()*.16,h*(.88+random()*.38),random()]);
    }
  }
  // Evergreen border inside the raised beds at the two steles. Also close
  // the bare gaps between the pavement and the Fire Cube planting strip.
  for(const side of [-1,1]){
    for(const [i,off] of [0,1,2,3].entries()){
      const x=side<0?172+3.8*off:192+off*3.8,z=side<0?518.55-.15*(x-178):515.65-.15*(x-198);
      const y=terrainHeight(x,z)+.30;
      plantings.push([x,y,z,1.28,.94+random()*.22,random()]);
      if(i===1||i===3)trees.push({x,z,y,s:1.06+random()*.19,tint:random(),species:'camphor',plaza:true});
    }
  }
  for(const [x,z,s] of [[-243.6,641,1.25],[-240.5,648,1.13],[-253.8,616,1.32],
    [-231.3,635.6,1.05],[-223.8,633.8,1.23],[-217.5,631.2,1.11],[-211.8,629.1,1.18]]){
    trees.push({x,z,y:terrainHeight(x,z),s,tint:random(),species:random()<.35?'fresh':'camphor',plaza:true});
  }
  for(let i=0;i<18;i++){
    const x=-235.9+i*1.43,z=638.6-i*.556;
    plantings.push([x,terrainHeight(x,z),z,.83,.55+random()*.19,random()]);
  }
  // The red hall's south corner has a clipped hedge and a small tree
  // group behind the service lane (fang_2.jpg).
  for(const [dx,dz] of [[-.56,-.828],[.842,-.54]]){
    for(let i=0;i<12;i++){
      const x=-220.44+dx*i*1.38, z=611.93+dz*i*1.38;
      plantings.push([x,terrainHeight(x,z),z,.87,.81+random()*.19,random()]);
      if(i===3||i===9)trees.push({x,z,y:terrainHeight(x,z),s:1+random()*.18,tint:random(),species:'fresh',plaza:true});
    }
  }
  const bud=new THREE.SphereGeometry(1,16,10);
  const pos=bud.attributes.position;
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
    const swell=1+.043*Math.sin(13*x+3*z)*Math.cos(14*y-7*z);
    pos.setXYZ(i,swell*x,Math.max(-.64,swell*y),swell*z);
  }
  bud.computeVertexNormals();
  const shrubs=new THREE.InstancedMesh(bud,M.hedge,plantings.length);
  const obj=new THREE.Object3D();
  for(const [i,[x,y,z,s,h,r]] of plantings.entries()){
    obj.position.set(x,y+.62*h,z);obj.rotation.y=6.28*r;obj.scale.set(s,h,.9*s);
    obj.updateMatrix();shrubs.setMatrixAt(i,obj.matrix);
    shrubs.setColorAt(i,new THREE.Color().setRGB(.84+r*.58,.92+r*.28,.77+r*.16));
  }
  shrubs.name='河岸与碑前修剪灌木';shrubs.receiveShadow=shrubs.castShadow=true;
  shrubs.userData.detailRange=410;
  root.add(shrubs);
  return root;
}
