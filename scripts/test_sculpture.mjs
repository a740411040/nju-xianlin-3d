import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { figureGeometry } from '../src/chuang.js';
import { chuangSite, HEIGHT, PITS, BOLLARDS, UNIT } from '../src/chuangSite.js';
import { TerrainSampler, pip } from '../src/utils.js';
import { createMobility } from '../src/mobility.js';

const raw=readFileSync(new URL('../public/data/chuang.bin',import.meta.url));
const blob=raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength);
assert.throws(()=>figureGeometry(blob.slice(0,-2)),/数据不完整/);
const g=figureGeometry(blob),{position,normal}=g.attributes,index=g.index.array;
const N=position.count;
const edges=new Set();
const a=new Vector3(),b=a.clone(),c=a.clone(),n=a.clone(),v=a.clone();
const shoes=[0,0],hands=[0,0];
for(let i=0;i<N;i++){
  a.fromBufferAttribute(position,i);
  assert(Number.isFinite(a.x+a.y+a.z));
  assert(Math.abs(n.fromBufferAttribute(normal,i).length()-1)<1e-5);
  assert(a.y>=-.0001,'feet must rest on the top course');
  if(a.y<.002)shoes[+(a.x>0)]++;
  if(Math.abs(a.x)>309.9*UNIT)hands[+(a.x>0)]++;
}
assert(shoes.every(count=>count>8)&&hands.every(count=>count>8));
for(let i=0;i<index.length;i+=3){
  n.set(0,0,0);
  for(let j=0;j<3;j++){
    const from=index[i+j],to=index[i+(j+1)%3];
    assert(from!==to&&from<N&&!edges.has(from*N+to),'degenerate or non-manifold edge');
    edges.add(from*N+to);
    n.add(v.fromBufferAttribute(normal,from));
  }
  a.fromBufferAttribute(position,index[i]);
  b.fromBufferAttribute(position,index[i+1]).sub(a);
  c.fromBufferAttribute(position,index[i+2]).sub(a);
  assert(b.cross(c).dot(n)>0,'face normal disagrees with vertex winding');
}
for(const edge of edges)assert(edges.has((edge%N)*N+Math.floor(edge/N)),'open boundary');
assert.equal(N-edges.size/2+index.length/3,2);
const data=JSON.parse(readFileSync(new URL('../public/data/campus.json',import.meta.url),'utf8'));
const sampler=new TerrainSampler(data.terrain);
const site=chuangSite(data,(x,z)=>sampler.height(x,z));
const mob=createMobility({data,sampler,flightVolumes:site.volumes});
assert(pip(site.x,site.z,site.base));
assert.deepEqual(mob.destination('chuang'),site.approach);
for(const [x,z] of [...PITS,...BOLLARDS])assert(mob.blocked(x,z));
const flight={x:site.x,z:site.z,y:site.y+HEIGHT+6,yaw:0,pitch:0,speed:0};
for(let i=0;i<18;i++)mob.step(flight,{up:-1,sprint:true},1/15,'fly');
assert(Math.abs(flight.y-site.y-HEIGHT-.65)<.01,'descent must stop at the lintel');
console.log(JSON.stringify({vertices:N,triangles:index.length/3,edges:edges.size/2,shoes,hands,flightStop:flight.y}));
