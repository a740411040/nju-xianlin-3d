import * as THREE from 'three';
import { mulberry32, pipAnyHole } from './utils.js';

// Precompute contact shade in campus metres once. The blurred mask can be
// sampled on curved terrain and sidewalks, avoiding floating shadow planes.
function contactTexture(data, trees) {
  const size = 2048;
  const make = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    return canvas.getContext('2d');
  };
  const context = make();
  context.translate(size/2,size/2);
  context.fillStyle = '#fff';
  const outline = ring => {
    for(let i=0;i<ring.length;i++) {
      const [x,z]=ring[i];
      if(i) context.lineTo(x,z); else context.moveTo(x,z);
    }
    context.closePath();
  };
  for (const b of data.buildings) {
    context.beginPath();
    outline(b.outer);
    for (const ring of b.inners || []) outline(ring);
    context.fill('evenodd');
  }
  for (const b of Object.values(data.landmarks)) {
    if (!b.outerLocal || !Number.isFinite(b.rotY)) continue;
    context.save();
    context.translate(b.cx,b.cz);
    context.rotate(-b.rotY);
    context.beginPath();
    outline(b.outerLocal);
    context.fill();
    context.restore();
  }
  context.globalAlpha=0.58;
  for(const t of trees) {
    context.beginPath();
    context.arc(t.x,t.z,2.25*t.s,0,Math.PI*2);
    context.fill();
  }
  const out=make();
  out.fillStyle='#000';out.fillRect(0,0,size,size);
  for (const [radius,strength] of [[7,0.52],[1.2,0.78]]) {
    out.globalAlpha=strength;
    out.filter='blur('+radius+'px)';
    out.drawImage(context.canvas,0,0);
  }
  const map=new THREE.CanvasTexture(out.canvas);
  map.flipY=false;
  return map;
}

const leafSource = `
  vec3 baseLeaf=diffuseColor.rgb;
  float lum=dot(baseLeaf,vec3(0.26,0.62,0.12));
  float branch=0.5+0.5*sin(vGardenSeed*121.73);
  // Some mature camphors remain green even in winter.
  vec3 green=vec3(0.52,1.04,0.36)*lum;
  vec3 scarlet=mix(vec3(1.95,0.38,0.10),vec3(2.15,1.18,0.18),branch);
  if(uSeason<0.5) {
    diffuseColor.rgb=mix(baseLeaf,green*1.5,0.44);
    if(uPlum>0.5 || branch<0.095) diffuseColor.rgb=mix(baseLeaf,vec3(1.00,0.56,0.70)*max(0.48,lum),0.78);
  } else if(uSeason<1.5) {
    diffuseColor.rgb=mix(baseLeaf,green,0.34);
  } else if(uSeason<2.5){
    diffuseColor.rgb=mix(baseLeaf,scarlet*(lum+0.035),smoothstep(0.06,0.38,branch));
  } else {
    diffuseColor.rgb=mix(baseLeaf,vec3(0.55,0.57,0.45)*lum,0.62);
  }
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.84,0.89,0.94),uSnow*smoothstep(0.36,0.9,vUvLeaf.y)*0.86);
`;

function plantMaterial(mat, leaf, plum, uniforms) {
  mat.customProgramCacheKey=()=>leaf?'plant-v3':'flag-v3';
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms,{uPlum:{value:plum?1:0}});
    shader.vertexShader='uniform float uBreeze, uGust; varying float vGardenSeed; varying vec2 vUvLeaf;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`#include <begin_vertex>
      vUvLeaf=uv;
      vGardenSeed=1.0;
      #ifdef USE_INSTANCING
        vGardenSeed=dot(instanceMatrix[3].xz,vec2(0.413,0.177));
        float wind=sin(1.3*uBreeze+vGardenSeed)+0.43*sin(uBreeze*2.8+position.z*1.45+vGardenSeed);
        transformed.x+=wind*uGust*smoothstep(0.05,6.9,position.y);
        transformed.z+=uGust*0.3*cos(vGardenSeed*0.73+uBreeze*1.73)*smoothstep(0.1,6.0,position.y);
      #else
        float stretch=clamp((position.x+2.1)/4.2,0.,1.);
        transformed.z+=stretch*(sin(position.x*2.12-uBreeze*4.25+position.y*0.3)*0.43+sin(uBreeze*2.53)*0.24);
        transformed.y+=stretch*0.13*sin(position.x*2.3-uBreeze*3.7);
      #endif`);
    if(leaf) {
      shader.fragmentShader='uniform float uSeason, uSnow, uPlum; varying float vGardenSeed; varying vec2 vUvLeaf;\n'+shader.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n'+leafSource);
    }
  };
  mat.needsUpdate=true;
}

function surfaceMaterial(mat,type,universals) {
  const lawn=type==='lawn';
  const roof=type==='roof';
  const wall=type==='wall';
  mat.customProgramCacheKey=()=> 'surface-3-'+type;
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,universals);
    shader.vertexShader='varying vec3 vGroundP;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      vGroundP=(modelMatrix*vec4(transformed,1.0)).xyz;
      #include <project_vertex>`);
    const prelude=`
      varying vec3 vGroundP;
      uniform sampler2D uContact;
      uniform float uSeason, uSnow, uWet;
      float groundHash(vec2 p){
        vec3 v=fract(vec3(p.xyx)*0.1031);
        v+=dot(v,v.yzx+33.33);
        return fract((v.x+v.y)*v.z);
      }
      float patchNoise(vec2 p) {
        vec2 c=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(groundHash(c),groundHash(c+vec2(1.0,0.0)),f.x),
          mix(groundHash(c+vec2(0.0,1.0)),groundHash(c+vec2(1.0)),f.x),f.y);
      }`;
    const patch=`
      vec2 pLand=vGroundP.xz;
      float mLand=patchNoise(pLand*0.044)*0.62+patchNoise(pLand*0.13)*0.28+patchNoise(pLand*0.73)*0.10;
      float buildShade=texture2D(uContact,pLand/2048.0+0.5).r;
      ${lawn?`
        vec3 tint = uSeason<0.5 ? vec3(1.22,1.40,0.95) : uSeason<1.5 ? vec3(0.80,1.05,1.31)
          : uSeason<2.5 ? vec3(1.53,1.08,0.79) : vec3(1.31,1.12,0.99);
        diffuseColor.rgb*=tint*mix(vec3(.78,.83,.83),vec3(1.19,1.14,1.12),mLand);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.64,0.67,0.63),max(uSeason-2.0,0.0)*0.18);
      `:''}
      ${wall?`
        float stains=patchNoise(vec2(dot(pLand,vec2(1.0,1.0))*1.1,vGroundP.y*0.13));
        diffuseColor.rgb*=0.86+0.17*stains;
        diffuseColor.rgb*=mix(0.73,1.0,smoothstep(0.0,3.1,vGroundP.y));
      `:`
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.81,.87,.93),uSnow*${lawn||roof?'0.93':'0.48'}*smoothstep(-0.13,0.5,mLand));
        diffuseColor.rgb*=1.0-uWet*(0.15+0.17*mLand);
        ${roof?'diffuseColor.rgb*=0.83+0.34*mLand;':'diffuseColor.rgb*=1.0-buildShade*0.68;'}
      `}`;
    shader.fragmentShader=(prelude+'\n'+shader.fragmentShader)
      .replace('#include <color_fragment>','#include <color_fragment>\n'+patch)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
         roughnessFactor=mix(roughnessFactor,0.26,uWet*${wall||lawn?'0.24':'0.73'});`);
  };
  mat.needsUpdate=true;
}

function shore(scene,data) {
  const lake=data.waters.find(w=>w.name==='藜照湖');
  if(!lake) return;
  const pos=[],colors=[],rng=mulberry32(427);
  const {outer,level}=lake;
  const color=new THREE.Color();
  for(let i=0;i<outer.length;i++) {
    const a=outer[i],b=outer[(i+1)%outer.length];
    if(a[0]<264 || a[1]>443) continue;
    const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    for(let j=0;j<len;j+=0.36) {
      if(Math.sin(j*.45+i*7)<-.18) continue;
      const x=THREE.MathUtils.lerp(a[0],b[0],j/len);
      const z=THREE.MathUtils.lerp(a[1],b[1],j/len);
      for(let k=0;k<12;k++){
        const xx=x+rng()*5-2.5,zz=z+rng()*5-2.5;
        if(!pipAnyHole(xx,zz,outer,lake.inners)) continue;
        const h=0.28+rng()*1.05,t=rng()*6.28,w=.04+rng()*.04;
        const dx=Math.cos(t)*w,dz=Math.sin(t)*w;
        pos.push(xx+dx,level-.03,zz+dz,xx-dx,level-.03,zz-dz,xx+dz*4,level+h,zz-dx*4);
        color.setHSL(.16+rng()*.11,.39,.22+rng()*.16);
        for(const f of [.48,.62,1.25]) colors.push(color.r*f,color.g*f,color.b*f);
      }
    }
  }
  if(pos.length) {
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    const mesh=new THREE.Mesh(g,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}));
    mesh.name='藜照湖岸 · 芦苇';
    scene.add(mesh);
  }
}

export function createSeasons({scene,modelRoot,M,data,trees,outsideScenery}) {
  const u = {
    uSeason:{value:1},uSnow:{value:0},uWet:{value:0},uGust:{value:0.135},
    uBreeze:{value:0},uContact:{value:contactTexture(data,trees)},
  };
  const used=new Set();
  const apply=(m,type)=>{
    if(!m || used.has(m)) return;
    used.add(m);
    surfaceMaterial(m,type,u);
  };
  const terrain=modelRoot.getObjectByName('校区地形').material;
  apply(terrain,'lawn');
  outsideScenery[0]?.traverse(o=>{if(o.isMesh) apply(o.material,'lawn');});
  const woodland=outsideScenery[1]?.getObjectByName('道路阔叶树');
  if(woodland)plantMaterial(woodland.material,true,false,u);
  modelRoot.traverse(o=>{
    if(!o.isMesh) return;
    if(o.name.startsWith('树冠_')) plantMaterial(o.material,true,o.name.includes('blossom'),u);
    if(o.material===M.signMats.flag) plantMaterial(o.material,false,false,u);
    if(o.name.startsWith('立面构件_')) apply(o.material,'wall');
    if(/^(车行道|人行道与路缘|步道|石桥铺装)$/.test(o.name)) apply(o.material,'paving');
    if(/^(建筑屋面|宿舍屋面|坡屋顶)$/.test(o.name)) apply(o.material,'roof');
  });
  shore(scene,data);
  const seasons=['spring','summer','autumn','winter'];
  return (time,season,weather)=>{
    u.uSeason.value=Math.max(0,seasons.indexOf(season));
    u.uSnow.value=weather==='snow'?1:season==='winter'?0.18:0;
    u.uWet.value=weather==='rain'?1:0;
    u.uBreeze.value=time;
    u.uGust.value=weather==='rain'?0.28:0.135;
  };
}
