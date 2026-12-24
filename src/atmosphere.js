import * as THREE from 'three';
import { mulberry32 } from './utils.js';
import { createSeasons } from './seasons.js';

const { clamp, smoothstep, lerp } = THREE.MathUtils;
const V = THREE.Vector3;
const C = THREE.Color;
const tint = (a,b,f) => new C(a).lerp(new C(b), f);

function skyDome() {
  const rnd=mulberry32(1577);
  const bytes=Uint8Array.from({length:256*256},()=>Math.floor(rnd()*256));
  const noise=new THREE.DataTexture(bytes,256,256,THREE.RedFormat);
  noise.magFilter=noise.minFilter=THREE.LinearFilter;
  noise.wrapS=noise.wrapT=THREE.RepeatWrapping;
  noise.needsUpdate=true;
  const u={t:{value:0},noiseTex:{value:noise},sun:{value:new V()},top:{value:new C()},
    horizon:{value:new C()},cloud:{value:new C()},glow:{value:new C()},
    night:{value:0},overcast:{value:0},twilight:{value:0}};
  const mat=new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,depthTest:false,toneMapped:false,uniforms:u,
    vertexShader:`
      varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
        gl_Position.z=gl_Position.w*0.99999;
      }`,
    fragmentShader:`
      uniform float t,night,overcast,twilight;
      uniform vec3 sun,top,horizon,cloud,glow;
      uniform sampler2D noiseTex;
      varying vec3 ray;
      float wind(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.0-2.0*f);
        return texture2D(noiseTex,(i+f+.5)/256.).r;
      }
      float layers(vec2 p) {
        float n=0.0;
        mat2 m=mat2(1.67,1.21,-1.21,1.67);
        n+=.52*wind(p);p=m*p+2.5;
        n+=.25*wind(p);p=m*p-7.;
        n+=.13*wind(p);p=m*p+1.;
        n+=.07*wind(p);p=m*p;
        return n+.03*wind(p);
      }
      void main(){
        vec3 d=normalize(ray);
        float h=max(.0,d.y);
        float g=smoothstep(.0,.92,pow(h,.54));
        vec3 color=mix(horizon,top,g);
        float alignment=clamp(dot(d,sun),0.0,1.0);
        float haze=pow(alignment,8.)*.22+pow(alignment,130.)*.52+pow(alignment,1250.)*.84;
        color=mix(color,glow,min(1.,haze*(1.-overcast*.94)));
        vec2 uv=d.xz/(h+.09);
        if(night>.08 && h>.04){
          vec2 grid=d.xz/(h+1.)*560.;
          float spark=texture2D(noiseTex,(floor(grid)+.5)/256.).r;
          float star=1.-smoothstep(.035,.24,length(fract(grid)-.5));
          color+=vec3(.76,.86,1.)*star*step(.988,spark)*night*smoothstep(.05,.45,h);
        }
        if(h>.01){
          vec2 flow=uv*2.15+vec2(t*.008,-t*.0032);
          float n=layers(flow);
          float density=smoothstep(.535-overcast*.29,.705-overcast*.19,n)*smoothstep(.012,.14,h);
          float light=0.79+.24*smoothstep(.54,.84,n);
          vec3 cloudLight=mix(cloud*light,glow,twilight*pow(alignment,3.)*.4);
          color=mix(color,cloudLight,density*(.83+overcast*.12));
        }
        float disk=smoothstep(.99984,.99995,alignment)*(1.-overcast)*smoothstep(.0,.04,h);
        color=mix(color,mix(vec3(1.,.96,.8),vec3(.87,.94,1.),night),disk);
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(9000,40,24),mat);
  mesh.name='天穹';
  mesh.frustumCulled=false;
  mesh.renderOrder=-500;
  return {u,mesh};
}

// Camera-relative precipitation wraps on a world grid. Individual flakes and
// rain streaks retain their positions when the observer pans or turns.
function precipitation(scene) {
  const max=5200;
  const rng=mulberry32(9875);
  const positions=new Float32Array(max*6);
  const phases=new Float32Array(max*2);
  const edges=new Float32Array(max*2);
  for(let i=0;i<max;i++){
    const x=rng(),y=rng(),z=rng(),v=rng();
    for(let j=0;j<2;j++){
      const k=2*i+j;
      positions.set([x,y,z],k*3);
      phases[k]=v;
      edges[k]=j;
    }
  }
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.BufferAttribute(positions,3));
  geom.setAttribute('pace',new THREE.BufferAttribute(phases,1));
  geom.setAttribute('edge',new THREE.BufferAttribute(edges,1));
  const u={t:{value:0},snow:{value:0},shade:{value:1},pixel:{value:1}};
  const base={
    uniforms:u,transparent:true,depthWrite:false,depthTest:true,blending:THREE.NormalBlending,
    vertexShader:`
      uniform float t,snow,pixel;
      attribute float edge,pace;
      varying float strength;
      void main(){
        vec3 box=vec3(46.,27.,46.);
        vec3 drift=vec3(t*1.55,-t*mix(13.3,1.34,snow)*(pace*.45+.79),-t*.54);
        drift.x+=snow*.65*sin(t*1.34+pace*39.);
        drift.z+=snow*.48*cos(t*1.7+pace*24.);
        vec3 p=mod((position-.5)*box+drift-cameraPosition+box*.5,box)-box*.5;
        float dist=length(p);
        strength=(1.-smoothstep(12.,23.,dist))*smoothstep(.45,2.35,dist)*mix(.36,.95,snow);
        p+=(1.0-snow)*edge*vec3(-.057,.44,-.021);
        vec4 v=viewMatrix*vec4(p+cameraPosition,1.);
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(pixel*(1.2+pace*2.3)*6.8/max(1.,-v.z),1.,pixel*6.);
      }`,
  };
  const rain=new THREE.LineSegments(geom,new THREE.ShaderMaterial({...base,fragmentShader:`
    uniform float shade;
    varying float strength;
    void main(){ gl_FragColor=vec4(vec3(.75,.84,.92)*shade,strength); }
  `}));
  const flakes=new THREE.Points(geom,new THREE.ShaderMaterial({...base,fragmentShader:`
    varying float strength;
    uniform float shade;
    void main(){
      float a=1.-smoothstep(.16,.50,length(gl_PointCoord-.5));
      gl_FragColor=vec4(vec3(.98,.99,1.)*shade,strength*a*.65);
    }
  `}));
  const group=new THREE.Group();group.name='天气粒子';
  rain.frustumCulled=flakes.frustumCulled=false;
  rain.renderOrder=flakes.renderOrder=80;
  group.add(rain,flakes);scene.add(group);
  return (time,weather,quality,night,dpr)=>{
    rain.visible=weather==='rain';
    flakes.visible=weather==='snow';
    group.visible=rain.visible||flakes.visible;
    u.t.value=time;u.snow.value=flakes.visible?1:0;u.shade.value=1-.46*night;u.pixel.value=dpr;
    geom.setDrawRange(0,quality==='high'?max*2:quality==='medium'?6200:3200);
  };
}

export function createAtmosphere(opts) {
  const {scene,renderer,camera,modelRoot,M}=opts;
  const seasonUpdate=createSeasons(opts);
  const particles=precipitation(scene);
  const sky=skyDome();
  scene.add(sky.mesh);
  scene.fog=new THREE.FogExp2(0xc7d9e5,.00032);
  const sun=new THREE.DirectionalLight(0xfff7dc,3.25);
  sun.castShadow=true; sun.name='日月主光';
  sun.shadow.mapSize.set(4096,4096);
  sun.shadow.bias=-0.00018;
  sun.shadow.normalBias=.34;
  sun.shadow.autoUpdate=false;
  const hemi=new THREE.HemisphereLight(0xe5f0ff,0x928069,1.22);
  scene.add(sun,sun.target,hemi);
  const accents=[[172,30,445,0xffcf91,94],[-50,37,435,0xb9dbff,98],[-15,26,458,0xffcf8b,89],
    [-206,33,547,0xffbf9c,76],[-239.5,6.1,628.5,0xfff1d5,10,11],[225,77,-478,0xbcd8ff,72],[203,20,555,0xffdc9f,73],[198,6.3,568.4,0xffebca,11,6],
    [240,12,852,0xffdb99,70],[428,22,410,0xffd6a3,79],[-286,16,712,0xffcc86,70],[440,21,548,0xffdc9a,80]];
  // Keep the number of lights fixed through dusk. Changing it recompiles every
  // lit material, which can stall both the clock and the camera for seconds.
  const lamps=Array.from({length:3},()=>{
    const light=new THREE.PointLight(0xffffff,0,160,1.41);
    scene.add(light);
    return light;
  });
  const fixtures=accents.map(([x,y,z,color,power,bounce=0])=>({pos:new V(x,y,z),color,power,bounce,dist:0}));
  let lampStrength=0;

  const pmrem=new THREE.PMREMGenerator(renderer);
  // One neutral diffuse probe. Sun, sky, fog and highlights vary continuously
  // without recomputing an expensive PMREM on each minute of accelerated time.
  const probeScene=new THREE.Scene();
  const ig=new THREE.SphereGeometry(30,32,20);
  const coords=ig.attributes.position,cols=[];
  for(let i=0;i<coords.count;i++) {
    const h=coords.getY(i)/30;
    const c=h>=0?tint('#e8eef2','#639ad9',h):tint('#8d907d','#535642',-h);
    cols.push(c.r,c.g,c.b);
  }
  ig.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));
  const probe=new THREE.Mesh(ig,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.BackSide}));
  probeScene.add(probe);
  const environment=pmrem.fromScene(probeScene,.035);
  scene.environment=environment.texture;
  pmrem.dispose();ig.dispose();probe.material.dispose();

  let lastMinute='',time=0,elapsed=0,night=0,shadowKey='',updates=0,dayExposure=1;
  const direction=new V(), focus=new V(),sc=sun.shadow.camera;
  function illumination(hour,season,weather) {
    const key=[Math.floor(hour*60),season,weather].join('/');
    if(key===lastMinute)return;
    lastMinute=key;
    shadowKey='';
    const span=season==='summer'?14:season==='winter'?10.4:12.2;
    const height=Math.cos((hour-12)*Math.PI/span);
    const light=smoothstep(height,-.15,.19);
    const dusk=1-smoothstep(Math.abs(height-.072),.03,.46);
    const grey=weather==='rain'?.87:weather==='snow'?.71:0;
    night=1-light;
    const noon=season==='winter'?0.64:season==='summer'?1.26:0.99;
    const alt=Math.max(.04,height*noon)+night*.64;
    const az=THREE.MathUtils.degToRad(20+(12-hour)*13.8+night*162);
    direction.set(Math.sin(az)*Math.cos(alt),Math.sin(alt),Math.cos(az)*Math.cos(alt)).normalize();
    const u=sky.u;
    u.night.value=night; u.twilight.value=dusk; u.overcast.value=grey;
    u.sun.value.copy(direction);
    const top=tint('#235daa','#737e94',grey).lerp(new C('#6e658f'),dusk).lerp(new C('#041027'),night);
    const horizon=tint('#d1e4ee','#bfccd3',grey).lerp(new C('#ffb881'),dusk*(1-grey*.76)).lerp(new C('#1e3553'),night);
    u.top.value.copy(top);u.horizon.value.copy(horizon);
    u.cloud.value.copy(tint('#fffdfa','#97a8b8',grey).lerp(new C('#f6b08b'),dusk*(1-grey)).lerp(new C('#172848'),night));
    u.glow.value.copy(tint('#fff3cb','#ff8640',dusk).lerp(new C('#718db9'),night));
    scene.fog.color.copy(horizon);
    scene.background=horizon;
    sun.color.copy(tint('#fff0d6','#ff9d58',dusk).lerp(new C('#9cbbf8'),night));
    sun.intensity=(.52+light*2.7)*(1-grey*.86);
    hemi.color.copy(tint('#d1e7ff','#ffd5c5',dusk*.6).lerp(new C('#6c8bbe'),night));
    hemi.groundColor.copy(tint('#a29b86','#957368',dusk*.7).lerp(new C('#283555'),night));
    hemi.intensity=.36+light*(.69+grey*.38);
    scene.environmentIntensity=.12+light*(.53-.12*grey);
    dayExposure=.99+night*.25+dusk*.09;
    const lit=clamp(night+dusk*.39+grey*.08,0,1);
    M.lampBulb.emissiveIntensity=.15+lit*3.9;
    M.lampGlow.opacity=lit*.84;
    M.bridgeLightStrip.emissiveIntensity=.1+lit*2.2;
    const sleep=hour<5?0.34:hour>=23?.6:1;
    for (const m of M.detailWindowMats || []) m.userData.nightUniform.value=lit*1.27*sleep;
    for (const rec of M.nightMaterials) {
      rec.mat.emissiveIntensity=lerp(rec.day,rec.night,lit)*(0.65+sleep*.35);
    }
    lampStrength=lit;
    document.body.classList.toggle('theme-night',night>.54);
    updates++;
  }
  function shadows(target,mode,dt,quality,weather) {
    const orbit=mode==='orbit';
    const dist=orbit?camera.position.distanceTo(target):0;
    if(orbit) focus.copy(target);
    else camera.getWorldDirection(focus).multiplyScalar(24).add(camera.position);
    const radius=orbit?Math.max(56,Math.min(1350,Math.ceil(dist*.84/8)*8)):mode==='fly'?Math.min(1080,Math.max(88,camera.position.y*1.81)):72;
    const grid=radius>300?10:3;
    const x=Math.round(focus.x/grid)*grid;
    const z=Math.round(focus.z/grid)*grid;
    const key=[x,z,Math.round(radius),quality,lastMinute].join('/');
    elapsed+=dt;
    if(key!==shadowKey){
      shadowKey=key;
      for(const p of fixtures)p.dist=Math.hypot(p.pos.x-x,p.pos.z-z);
      fixtures.sort((a,b)=>a.dist-b.dist);
      for(let i=0;i<lamps.length;i++){
        const {pos,color,power,bounce,dist:range}=fixtures[i], lamp=lamps[i];
        lamp.position.copy(pos);
        lamp.color.setHex(color);
        lamp.intensity=(power*lampStrength+bounce*(1-lampStrength))*(1-smoothstep(range,164,292));
      }
      sun.target.position.set(x,0,z);
      sun.position.copy(sun.target.position).addScaledVector(direction,2300);
      sc.left=sc.bottom=-radius;
      sc.right=sc.top=radius;
      sc.near=1;sc.far=4900;
      sc.updateProjectionMatrix();
      sun.shadow.normalBias=clamp(radius*1.8/sun.shadow.mapSize.x,.055,.7);
      sun.shadow.bias=-clamp(radius/sun.shadow.mapSize.x*.00045,.000016,.00032);
      sun.shadow.needsUpdate=true;
    }
    if(sun.shadow.needsUpdate || elapsed>(radius>390?.8:quality==='low'?.16:.065)) {
      sun.shadow.needsUpdate=true;
      elapsed=0;
    }
    const base=weather==='clear'?.00037:weather==='rain'?.00136:.00187;
    const altitude=orbit?dist:camera.position.y;
    scene.fog.density=base/(1+Math.max(0,altitude-400)*(weather==='clear'?.00057:.00167));
  }
  function update(dt,{hour,season,weather,mode,quality,indoors,target}) {
    time+=dt;
    illumination(hour,season,weather);
    renderer.toneMappingExposure=indoors?1.04:dayExposure;
    if(indoors) return;
    sky.mesh.position.copy(camera.position);
    sky.u.t.value=time;
    seasonUpdate(time,season,weather);
    particles(time,weather,quality,night,renderer.getPixelRatio());
    shadows(target,mode,dt,quality,weather);
    if(M.waterNormalMap) M.waterNormalMap.offset.set((time*.018)%1,(time*.011)%1);
  }
  return {update,sun,get night(){return night;},getStats:()=>({night,updates,shadowCenter:sun.target.position.toArray(),
    shadowRadius:sc.right,particleCount:scene.getObjectByName('天气粒子')?.visible?scene.getObjectByName('天气粒子').children[0].geometry.drawRange.count/2:0})};
}
