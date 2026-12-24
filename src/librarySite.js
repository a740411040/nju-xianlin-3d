// Ground plans from data/ref/lib_2.jpeg, scaled between the two canal
// crossings. Positive local Z points towards the South Gate.
// A common footprint for the entrance, collision solver and camera. The
// old split flight left an open trench at x=14 and a missing top landing.
export const TERRACE=[
  [-70,-47],[-68,-18],[-58,-14],[-58,-3],[-68,-2],[-66,50],[-34,49],
  [-24,46],[-16,39.6],[-16,30.52],[19.5,30.52],[22,32.4],[31,39.5],[38,42],[67,43],
  [65,12],[64,-2],[60,-55],[30,-53],[22,-42],[8,-41],[11,-52],
];
export const STAIR={x:7.25,width:46.5,start:49.5,run:19,rise:4,count:20,rails:[-11,-1,9,19]};
export const FLAG_SQUARE={x:182.8,z:485.55,yaw:.151,w:53.6,d:10.65};
export const QUAY={x:181.3,z:462.05,yaw:.15,w:52.8,d:7.54};
export const PANEL_X=[-10.75,10.75];
export const PANEL_Z=2.87;
export const PARK_X=Array.from({length:18},(_,i)=>(i<9?i-9:i-8)*2.68);
export const PARK_Z=-.47;
// Leave full-width continuations of both bridge axes between the cycle stands.
export const BIKE_RACKS=[[-55,-36,53.5],[-28,-21,53.5],[36.6,44,49.9],[45.3,58,47.8]];
// Follow the north curb of way 608727924. The east end turns back sharply;
// a rectangular apron would cover the carriageway and strand a bridge user.
export const APRON=[[-57,48],[-32,48],[-32,47.5],[32,47.5],[32,42.8],[60,42.8],
  [60,51.88],[55.09,52.08],[33.25,60.58],[5.15,62.73],[-30.92,65.26],[-57,66.1]];
export const APRON_RISE=.048;
export function atSquare(site,x,z){
  const c=Math.cos(site.yaw),s=Math.sin(site.yaw);
  return [site.x+c*x+s*z,site.z-s*x+c*z];
}
export function grade(site,terrainHeight){
  return terrainHeight(site.x,site.z)+.525;
}
