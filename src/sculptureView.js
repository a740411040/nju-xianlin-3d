import { Vector3, MathUtils } from 'three';

// Fit the visible geometry between the controls, including on phones in
// landscape. A lens shift keeps the orbit pivot on the centre of the work.
export function frameSculpture(camera,place,pos,target){
  const w=innerWidth,h=innerHeight,pad=MathUtils.clamp(.023*Math.min(w,h),8,19);
  const rect=sel=>document.querySelector(sel).getBoundingClientRect();
  const dock=rect('#dock'),card=rect('#place-card');
  const top=Math.max(rect('#identity').bottom,rect('.tools').bottom)+pad;
  let left=pad,bottom=(dock.height?dock.top:h)-pad;
  if(card.width>w*.60)bottom=Math.min(bottom,card.top-pad);
  else if(card.width)left=card.right+pad;
  const width=w-left-pad,height=Math.max(100,bottom-top);
  const eye=pos.clone().sub(target).normalize();
  const side=new Vector3(0,1,0).cross(eye).normalize();
  const up=new Vector3().crossVectors(eye,side);
  const focal=h/(2*Math.tan(MathUtils.degToRad(camera.fov/2)));
  const corners=[];
  place.group.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const g=mesh.geometry;
    if(!g.boundingBox)g.computeBoundingBox();
    const {min,max}=g.boundingBox;
    for(const x of [min.x,max.x])for(const y of [min.y,max.y])for(const z of [min.z,max.z]){
      const v=new Vector3(x,y,z).applyMatrix4(mesh.matrixWorld).sub(target);
      corners.push([v.dot(side)*focal,-v.dot(up)*focal,v.dot(eye)]);
    }
  });
  function projection(d){
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for(const [u,v,depth] of corners){
      const x=u/(d-depth),y=v/(d-depth);
      x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
    }
    return {width:x1-x0,height:y1-y0,x:(x0+x1)/2,y:(y0+y1)/2};
  }
  let lo=6,hi=100;
  for(let i=0;i<14;i++){
    const d=(lo+hi)/2,r=projection(d);
    if(r.width>width||r.height>height)lo=d;
    else hi=d;
  }
  const bounds=projection(hi);
  pos.copy(target).addScaledVector(eye,hi);
  camera.setViewOffset(w,h,bounds.x+(w-width)*.5-left,bounds.y+(h-height)*.5-top,w,h);
}

export function sculptureApproach(place,mode,mobility){
  const isDing=place.id==='ding';
  const at=mobility.destination(place.id);
  const dx=at[0]-place.target.x,dz=at[1]-place.target.z;
  const ratio=innerWidth/innerHeight;
  const heightFit=innerHeight<550?1.18:1;
  const span=(isDing?5.6:5.9)/(2*Math.tan(MathUtils.degToRad(mode==='bike'?37.5:34)));
  const portrait=ratio<.78&&innerHeight>550;
  const freeHeight=Math.max(152,innerHeight-408);
  const clearControls=portrait?(isDing?3.8:4.8)*innerHeight/(1.35*freeHeight)+(isDing?2.65:.94):0;
  const dist=Math.max((isDing?6.6:5.78)*heightFit,span/ratio+(isDing?2.6:.92),clearControls);
  const k=dist/Math.hypot(dx,dz);
  const point=mobility.snap(place.target.x+dx*k,place.target.z+dz*k,mode);
  const yaw=Math.atan2(place.target.x-point[0],point[1]-place.target.z);
  const refHeight=place.target.y-(isDing?.2:0);
  const pitch=Math.atan2(refHeight-mobility.ground(...point)-mobility.eyeHeight(mode),
    Math.hypot(place.target.x-point[0],place.target.z-point[1]));
  return {point,yaw,pitch:pitch-(portrait?34/innerHeight:0)};
}
