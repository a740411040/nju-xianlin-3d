import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeSafe, mulberry32, applyMeterUVs } from './utils.js';

const xy=(r,h)=>new THREE.Vector2(r,h);
const roundBox=(w,h,d,x,y,z,r=.015)=>new RoundedBoxGeometry(w,h,d,1,r).translate(x,y,z);
const lathe=(profile,n=64)=>new THREE.LatheGeometry(profile.map(p=>xy(...p)),n);
const ring=(radius,tube,h)=>new THREE.TorusGeometry(radius,tube,6,72).rotateX(Math.PI/2).translate(0,h,0);

// A pair of confronting kui motifs and the alternating wave band are relief,
// so the bright edge follows the sun. No speculative text in the inscription.
function relief(){
  const canvas=document.createElement('canvas');
  canvas.width=512;canvas.height=256;
  const c=canvas.getContext('2d');
  c.fillStyle='#777';c.fillRect(0,0,512,256);
  c.lineJoin=c.lineCap='round';
  const stroke=(d,w=8)=>{
    const p=new Path2D(d);
    c.strokeStyle='#282828';c.lineWidth=w+5;c.stroke(p);
    c.strokeStyle='#eee';c.lineWidth=w;c.stroke(p);
  };
  for(let i=0;i<4;i++){
    c.save();
    c.translate(128*i+(i%2?128:0),0);c.scale(i%2?-1:1,1);
    stroke('M 5 34 H 111 V 81 H 20 V 52 H 43 V 65 H 32 M 56 52 H 93 V 65 H 72 M 4 80 V 48',6);
    stroke('M 0 102 H 37 L 43 116 H 0 M 60 105 Q 90 88 105 121 L 129 170',8);
    stroke('M 0 133 H 40 Q 51 133 66 155 Q 85 187 94 193 Q 105 203 128 203',9);
    stroke('M 12 148 H 32 Q 36 148 36 156 Q 36 165 22 165 H 6 M 0 181 Q 42 184 55 175 M 0 199 H 20',7);
    stroke('M 55 123 Q 70 112 83 132 L 107 169 Q 115 181 128 181',7);
    stroke('M 19 216 L 45 201 M 36 221 L 62 205 M 55 224 L 77 209',5);
    c.restore();
  }
  for(const h of [21,91,229]){
    c.fillStyle='#353535';c.fillRect(0,h-2,512,7);
    c.fillStyle='#eee';c.fillRect(0,h,512,3);
  }
  const map=new THREE.CanvasTexture(canvas);
  map.wrapS=THREE.RepeatWrapping;map.anisotropy=8;
  const albedo=document.createElement('canvas');albedo.width=512;albedo.height=256;
  const paint=albedo.getContext('2d');
  const pixels=c.getImageData(0,0,512,256);
  const rand=mulberry32(1902);
  for(let i=0;i<pixels.data.length;i+=4){
    const x=(i/4)%512,y=Math.floor(i/2048);
    const green=Math.max(0,Math.sin(x*Math.PI/32+Math.sin(y*.11))*Math.sin(y*.23-x*Math.PI/64))*(.5+rand());
    const v=53+pixels.data[i]*.24+rand()*13;
    pixels.data[i]=v-green*13;pixels.data[i+1]=v-3+green*11;pixels.data[i+2]=v-9+green*14;
  }
  paint.putImageData(pixels,0,0);
  const patina=new THREE.CanvasTexture(albedo);
  patina.wrapS=THREE.RepeatWrapping;patina.colorSpace=THREE.SRGBColorSpace;patina.anisotropy=8;
  return new THREE.MeshStandardMaterial({map:patina,bumpMap:map,bumpScale:.029,metalness:.49,roughness:.52});
}

function handle(side){
  const outline=new THREE.Shape();
  outline.moveTo(-.288,0);outline.lineTo(-.298,.502);
  outline.quadraticCurveTo(-.297,.634,-.192,.652);
  outline.quadraticCurveTo(0,.674,.192,.652);
  outline.quadraticCurveTo(.297,.634,.298,.502);
  outline.lineTo(.288,0);outline.lineTo(.128,0);outline.lineTo(.121,.276);
  outline.quadraticCurveTo(.12,.339,.077,.339);outline.lineTo(-.077,.339);
  outline.quadraticCurveTo(-.12,.339,-.121,.276);outline.lineTo(-.128,0);
  outline.closePath();
  const g=new THREE.ExtrudeGeometry(outline,{
    depth:.164,bevelSize:.016,bevelThickness:.015,bevelSegments:3,curveSegments:5,
  });
  const uv=g.attributes.uv;
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*.83+.25,uv.getY(i)*.41+.635);
  return g.translate(0,0,-.082).rotateY(side*Math.PI/2).rotateZ(-side*.17).translate(1.19*side,3.015,0);
}

// Relief on the photographed front of the pedestal. Follow the visible
// silhouettes in the archive's oblique view, without assigning characters
// to worn strokes. These are small solid ribs, not flat letter decals.
function pedestalRelief(roundel=false){
  const pieces=[];
  function stroke(cx,h,z,dx,dy,profile,r=.006){
    const points=profile.map(([x,y])=>new THREE.Vector3(cx+dx*x,h-dy*y,z));
    const path=new THREE.CatmullRomCurve3(points);
    const rib=new THREE.TubeGeometry(path,2*points.length,r,6,false);
    pieces.push(rib);
    for(const p of [points[0],points.at(-1)]){
      pieces.push(new THREE.SphereGeometry(r,6,4).translate(p.x,p.y,p.z));
    }
  }
  if(roundel){
    // Short vertical hooks in the round seal, following the surviving
    // strokes independently of the surrounding horizontal scroll band.
    const marks=[
      [[-12,-43],[-24,-29],[-27,-7],[-30,14],[-29,33]],
      [[-31,-16],[-42,-9],[-41,6],[-29,11],[-13,9],[-11,26],[-19,31]],
      [[-14,-30],[-12,0],[-14,38]],[[-35,-25],[-16,-17],[-6,-18]],
      [[-1,-45],[10,-35],[15,-22],[2,-19],[2,26],[13,40]],
      [[19,-34],[27,-28],[26,-8],[17,4],[15,22],[24,28]],
      [[4,-7],[29,-13],[40,-5],[39,11],[28,20]],[[7,10],[21,11]],
    ];
    for(const path of marks)stroke(0,.466,1.721,.003,.003,path,.008);
    return pieces;
  }
  const motifs=[
    [-1.235,[
      [[-13,-28],[-1,-28],[-2,19],[-5,32]],
      [[-12,-16],[-5,-13],[-7,0],[-9,23],[-14,20],[-13,0],[-6,-2]],
      [[5,-34],[5,-14],[4,8],[6,32]],[[12,-32],[7,-19],[13,-13]],
      [[10,-7],[11,4],[7,10],[14,29]],[[-13,10],[-1,9]],
    ]],
    [-.684,[
      [[-8,-36],[-7,-9],[-6,14],[1,32]],
      [[1,-32],[8,-28]],[[2,-21],[7,-11],[8,1]],
      [[-7,-12],[0,-10],[-1,4],[-5,8],[5,13],[5,31]],
      [[0,14],[-1,29]],
    ]],
    [.685,[
      [[-8,-28],[-13,-22],[-12,-5],[-6,3],[-9,22]],
      [[-3,-31],[-3,-9],[-1,5],[0,25]],
      [[5,-30],[9,-25],[8,-13],[4,-6],[10,2],[10,29]],
      [[-9,-15],[3,-15]], [[-7,5],[6,3],[4,23],[-6,22]],
    ]],
    [1.235,[
      [[-6,-34],[-4,-25],[1,-19],[11,-14]],
      [[-4,-18],[-6,0],[-6,31],[-1,30],[-2,-16]],
      [[0,0],[7,-1]],[[0,12],[7,11]],
    ]],
  ];
  for(const [x,paths] of motifs){
    for(const path of paths)stroke(x,.466,1.678,.0055,.00268,path,.0075);
  }
  return pieces;
}

export function buildUniversityDing(M,sampler){
  const group=new THREE.Group();
  group.name='南京大学鼎';
  const x=195,z=565.4,y=sampler.height(192,550)+.32,angle=.155;
  group.position.set(x,y,z);group.rotation.y=angle;
  const bronze=new THREE.MeshStandardMaterial({color:0x615f56,metalness:.51,roughness:.49});
  const lightEdge=new THREE.MeshStandardMaterial({color:0x827964,metalness:.66,roughness:.42});
  const carved=relief();
  function add(name,parts,mat){
    const mesh=new THREE.Mesh(mergeSafe(parts),mat);
    mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
  }
  const socle=roundBox(4.36,.062,4.36,0,-.024,0);
  applyMeterUVs(socle,2.4,2.4,2.4);
  add('地面石砌边带',[socle],M.graniteDark);
  const plain=[roundBox(3.73,.14,3.73,0,.073,0),roundBox(3.53,.07,3.53,0,.162,0),
    roundBox(3.35,.56,3.35,0,.454,0),roundBox(3.4,.05,3.4,0,.753,0)];
  const polished=[],etched=[handle(-1),handle(1)];
  for(let i=0;i<4;i++){
    const a=Math.PI/2*i;
    plain.push(new THREE.CylinderGeometry(.206,.221,.058,40).rotateX(Math.PI/2).translate(0,.466,1.69).rotateY(a));
    for(const radius of [.187,.154]){
      polished.push(new THREE.TorusGeometry(radius,.009,6,36).translate(0,.466,1.721).rotateY(a));
    }
    for(const side of [-1,1]){
      for(const h of [.265,.664]){
        const band=roundBox(1.32,.104,.024,side*.985,h,1.68,.004);
        const uv=band.attributes.uv;
        for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*1.75,uv.getY(i)*.28+.63);
        etched.push(band.rotateY(a));
      }
    }
  }
  // The three legs flare at the foot, with a raised cuff and a median rib.
  for(let i=0;i<3;i++){
    const a=Math.PI*2*i/3;
    const mount=g=>g.translate(0,0,1.01).rotateY(a);
    plain.push(mount(lathe([[.2,.775],[.196,.81],[.171,.92],[.157,1.1],[.173,1.27],[.2,1.36],[.22,1.85]],28)));
    const cuff=lathe([[.176,1.225],[.213,1.295],[.248,1.65],[.24,1.88],[.22,1.92]],32);
    const uv=cuff.attributes.uv;
    for(let j=0;j<uv.count;j++)uv.setX(j,uv.getX(j)*1.5);
    etched.push(mount(cuff));
    for(const h of [1.245,1.294])polished.push(mount(ring(.194,.018,h)));
    plain.push(mount(roundBox(.076,.484,.112,0,1.59,.231,.01)));
    for(const side of [-1,1])plain.push(mount(new THREE.SphereGeometry(.061,10,6).scale(1,1,.74)
      .translate(.116*side,1.647,.21)));
  }
  const body=lathe([[.001,1.68],[.43,1.697],[.77,1.742],[.975,1.81],[1.14,1.89],
    [1.26,1.99],[1.34,2.11],[1.384,2.26],[1.38,2.4],[1.357,2.53],[1.33,2.59],
    [1.307,2.83],[1.323,2.95],[1.36,2.97]],96);
  const uv=body.attributes.uv;
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*4,(body.attributes.position.getY(i)-1.68)/1.32);
  etched.push(body);
  plain.push(lathe([[1.31,2.92],[1.416,2.966],[1.428,3.046],[1.39,3.068],[1.221,3.068],
    [1.204,3.033],[1.2,2.88],[1.23,2.55],[1.28,2.29],[1.235,2.115],[1.05,1.94],
    [.75,1.835],[.51,1.807],[.001,1.787]],96));
  polished.push(ring(1.356,.019,2.537),ring(1.331,.018,2.594),ring(1.41,.018,3.045));
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3;
    plain.push(roundBox(.083,.354,.153,0,2.75,1.366,.012).rotateY(a));
  }
  const medallion=mergeSafe(pedestalRelief(true));
  for(let i=0;i<4;i++){
    const seal=new THREE.Mesh(medallion,lightEdge);
    seal.rotation.y=i*Math.PI/2;
    seal.name='方座圆徽 · 钩连纹';
    seal.castShadow=seal.receiveShadow=true;
    group.add(seal);
  }
  add('方座正面 · 四组浅浮雕',pedestalRelief(),lightEdge);
  add('敞口、三足与方座',plain,bronze);
  add('双立耳与夔龙纹带',etched,carved);
  add('鎏光边棱',polished,lightEdge);
  const toward=(u,h,v)=>new THREE.Vector3(x+u*Math.cos(angle)+v*Math.sin(angle),y+h,z-u*Math.sin(angle)+v*Math.cos(angle));
  return {group,
    meta:{id:'ding',name:'南京大学鼎',tag:'校园雕塑 · 二源广场',
      desc:'二源广场的青铜鼎以南大馆藏的西周小克鼎为原型。绕着鼎身走一圈，可以看到立耳、三足和环绕腹部的夔龙纹。',
      anchor:toward(0,3.72,0),camPos:toward(3.4,2.76,6.12),target:toward(0,1.8,0),labelOffsetY:.62,group}};
}
