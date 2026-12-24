import * as THREE from 'three';
import { mulberry32, mergeSafe, pipAnyHole } from './utils.js';

// Street-level details share box batches. All placement uses the same measured
// wall directions as the facade generator; no separate set of campus coordinates.
export function createArchitecture(root) {
  const dummy = new THREE.Object3D();
  const groups = new Map();
  const color = new THREE.Color();
  const signs = [];
  const rng = mulberry32(92912);
  const fabrics = ['#a9bfc4','#bec4b8','#995862','#e9dac6','#4c6479','#e8e5d9','#b4a498'];
  const stone = ['#ebe0c8','#c2b6a4','#ded9ce','#afb6b4','#bec4c8'];
  const grilles = [];
  function part(name, tint, x, y, z, w, h, d, yaw, range) {
    if (!groups.has(name)) groups.set(name, { matrices: [], colors: [], range });
    const g = groups.get(name);
    dummy.position.set(x,y,z);
    dummy.scale.set(w,h,d);
    dummy.rotation.set(0,yaw,0);
    dummy.updateMatrix();
    g.matrices.push(...dummy.matrix.elements);
    color.set(tint);
    g.colors.push(color.r,color.g,color.b);
  }
  function decorate(b, edge, top, scheme) {
    const { mx,mz,nx,nz,tx,tz,L,yaw } = edge;
    const face = Math.atan2(nx,nz);
    const dorm = b.category === 'dorm';
    const dining = b.category === 'dining';
    const lab = /实验|化学|物理|工程|技术|科学|学院/.test(b.name || '');
    const accent = dorm ? '#875849' : dining ? '#954438' : lab ? '#38616b' : '#752858';
    const y = b.yBase;
    const local = (batch,c,offset,cy,depth,w,h,d,range=0) =>
      part(batch,c,mx+tx*offset+nx*depth,cy,mz+tz*offset+nz*depth,w,h,d,yaw,range);

    // Door reveal, contrasting portico, accessible-height pull handles.
    const front = '门厅与立面分色';
    local(front,'#213946',0,y+1.97,0.17,6.3,3.34,0.32);
    local(front,accent,0,y+3.73,0.44,6.95,0.64,0.44);
    for (const side of [-1,1]) {
      local(front,'#d9d1c0',side*3.28,y+2.07,0.44,0.44,3.68,0.84);
      local(front,'#959e9f',side*1.44,y+1.89,0.37,0.09,3.13,0.1);
      local(front,'#ced2cc',side*0.13,y+1.55,0.48,0.065,0.83,0.1);
      local(front,'#9c9c94',side*4.06,y+2.2,2.82,0.28,3.68,0.28);
    }
    local(front,'#a8b4b2',0,y+2.85,0.36,6.25,0.08,0.08);
    if (b.name && signs.length<128) signs.push({ name:b.name.split(/[（(、]/)[0].trim().slice(0,14), face,
      x:mx+nx*0.675,y:y+3.72,z:mz+nz*0.675 });

    const levels = Math.max(1,Math.round(b.levels));
    const step = b.height/levels;
    const n = Math.max(1,Math.round(L/scheme.bayTarget));
    const bay = L/n;
    const paint = stone[Math.floor(rng()*stone.length)];
    // Alternating brick balconies, ventilated laboratories and restaurant awnings.
    if (dorm) {
      for (let i=1;i<levels;i++) {
        local(front,paint,0,y+step*i+0.1,0.25,L,0.25,0.9);
        for (let j=0;j<n;j++) {
          const u = (j+0.5)*bay-L*0.5;
          if (j%3 === 0) local(front,'#bca490',u-bay/2,y+(i+0.5)*step,0.31,0.19,step,0.8);
          const h = y+i*step;
          if (rng()<0.57) {
            local('宿舍设备', '#d5d3c5',u+bay*0.27,h+0.69,0.44,0.86,0.53,0.51,210);
            local('宿舍设备', '#545d5f',u+bay*0.27,h+0.69,0.71,0.45,0.36,0.04,210);
          }
          if (rng()<0.36) {
            local('晾衣与窗帘','#686057',u,h+step-0.5,0.58,bay*0.7,0.033,0.04,152);
            for (let k=0;k<2;k++) {
              const len=0.64+rng()*0.53;
              local('晾衣与窗帘',fabrics[Math.floor(rng()*fabrics.length)],u+(k-0.5)*0.61,
                h+step-0.49-len/2,0.59,0.42+rng()*0.15,len,0.048,152);
            }
          }
        }
      }
      // Parcel lockers, letterbox fronts and sheltered cycle bays.
      const u = L*0.32;
      local(front,'#394853',u,y+1.08,0.78,4.3,2.01,0.85);
      for (let j=0;j<7;j++) for (let k=0;k<4;k++)
        local('快递柜门',j===3?'#e0a452':'#b0c4c3',u+j*0.58-1.74,y+0.39+0.46*k,1.23,0.54,0.42,0.04,110);
      if (L>42) {
        local(front, '#556268', -u,y+2.67,1.93,9.3,0.17,3.85);
        for(const t of [-4,0,4]) local(front,'#767f80',-u+t,y+1.4,2.93,0.095,2.58,0.095);
      }
    } else if (lab) {
      local(front,'#415d66',0,top-0.15,0.35,L+0.5,0.71,1.37);
      for (let k=1;k<n;k+=3) local(front,'#c8c8ba',k*bay-L/2,y+2.3+b.height/2,
        0.38,0.19,b.height-4.2,1.04);
      const dir = Math.atan2(nx,nz);
      for(let i=0;i<Math.min(8,n-1);i++) {
        const u=-L/2+2+i*3.65;
        const x=mx+u*tx-3.2*nx,z=mz+u*tz-3.2*nz;
        if (!pipAnyHole(x,z,b.outer,b.inners)) continue;
        part('屋面管线与风帽','#7b888a',x,top+1,z,1.2,2.0,1.0,dir);
        part('屋面管线与风帽','#cad1cf',x,top+2.06,z,1.55,0.18,1.32,dir);
        if(i>0 && pipAnyHole(x-tx*1.8,z-tz*1.8,b.outer,b.inners)) {
          part('屋面管线与风帽','#abb0a8',x-tx*1.8,top+0.52,z-tz*1.8,3.6,0.47,0.87,yaw);
        }
      }
    } else if (dining) {
      for(let i=1;i<levels;i++) {
        local(front,accent,0,y+step*i+0.55,0.33,L,0.83,0.88);
        local(front,'#dbc7a4',0,y+step*i+0.09,0.76,L+0.4,0.11,1.55);
      }
    } else {
      const band = rng() < 0.48 ? '#846755' : '#445868';
      for (const f of [1,levels-1]) local(front,band,0,y+step*f+0.26,0.14,L,0.36,0.36);
      if (n>=6) for (const s of [-1,1]) local(front,paint,s*(L/2-1.95),y+b.height/2,0.41,1.45,b.height,0.85);
    }
    // Paired recycling bins and a notice board, only close to the viewer.
    for(let j=0;j<2;j++) {
      local('分类回收与公告',j?'#33675f':'#365788',5.3+j*0.73,y+0.59,1.06,0.64,1.05,0.63,150);
      local('分类回收与公告','#293934',5.3+j*0.73,y+1.16,1.06,0.7,0.11,0.68,150);
    }
    local('分类回收与公告','#46585e',-6,y+1.63,0.21,2.62,1.45,0.2,150);
    for(let j=0;j<3;j++) local('分类回收与公告',j===1?'#cfc095':'#e3e3d6',-6.78+j*0.78,y+1.64,0.34,0.71,1.12,0.05,150);
  }
  function finish() {
    const box = new THREE.BoxGeometry();
    for (const [name,g] of groups) {
      const m=new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({roughness:0.75,metalness:0.1}),g.colors.length/3);
      m.instanceMatrix.array.set(g.matrices);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(g.colors),3);
      m.name=name;
      if(g.range) m.userData.detailRange=g.range;
      m.castShadow=!g.range;
      m.receiveShadow=true;
      root.add(m);
    }
    if(!signs.length) return;
    const c=document.createElement('canvas');
    c.width=1024;c.height=1024;
    const ctx=c.getContext('2d');
    ctx.fillStyle='#fff4d5'; ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='600 21px "Microsoft YaHei", sans-serif';
    signs.forEach(({name,face,x,y,z},i)=>{
      const col=i%4,row=Math.floor(i/4);
      ctx.fillText(name,col*256+128,row*32+16,240);
      const g=new THREE.PlaneGeometry(5.25,0.6);
      const uv=g.attributes.uv;
      for(let k=0;k<4;k++) uv.setXY(k,(col+uv.getX(k))/4,1-(row+1-uv.getY(k))/32);
      g.rotateY(face).translate(x,y,z);
      grilles.push(g);
    });
    const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
    const names=new THREE.Mesh(mergeSafe(grilles),new THREE.MeshBasicMaterial({map,alphaTest:0.35,side:THREE.DoubleSide}));
    names.name='楼名题字';
    root.add(names);
  }
  return { decorate, finish };
}
