// Shared by rendering, the movement solver and its routing worker. The centre
// is the survey POI. Dimensions and bearing follow the two oblique elevations.
export const UNIT = .00445;
export const BASE = 147 * UNIT;
export const HEIGHT = BASE + 930 * UNIT;
export const WIDTH = 1180 * UNIT;
export const DEPTH = 388 * UNIT;
export const YAW = -1.125;
export const PLAZA = [
  [-246.5,624.12],[-223.1,622.95],[-218.6,627.2],[-219.5,633.4],
  [-238.2,640.6],[-242.1,636.6],
];
// Plane trees set in paved pits behind the frame and beside the sports courts.
export const BOLLARDS = [[-233.9,624.6],[-232,628.5],[-230.7,631.0],[-229.2,633.9]];
export const PITS = [
  [-230.05,624.02,1.26],[-227.2,624.9,1.41],[-232.6,632.4,1.37],
  [-225.6,630.0,1.27],[-239.4,635.5,1.08],
];

export function chuangSite(data,terrainHeight) {
  const center=data.pois?.find(p=>p.name==='“闯”雕塑');
  if(!center)return null;
  const {x,z}=center;
  const cos=Math.cos(YAW),sin=Math.sin(YAW);
  const point=(u,v)=>[x+cos*u+sin*v,z-sin*u+cos*v];
  const corners=(left,right,back,front)=>[
    point(left,back),point(right,back),point(right,front),point(left,front),
  ];
  const y=terrainHeight(x,z)+.54;
  const base=corners(-WIDTH/2,WIDTH/2,-DEPTH/2,DEPTH/2);
  const volumes=[{outer:base,bottom:y,top:y+BASE},
    {outer:corners(-.54,.54,-.49,.80),bottom:y+BASE,top:y+BASE+736*UNIT},
    {outer:corners(-1.46,1.46,-.21,.23),bottom:y+BASE+507*UNIT,top:y+BASE+625*UNIT},
    {outer:corners(-1.83,1.83,-.24,.24),bottom:y+BASE+830*UNIT,top:y+HEIGHT}];
  for(const sign of [-1,1]){
    const mid=sign*361*UNIT;
    volumes.push({outer:corners(mid-.23,mid+.23,-.24,.24),bottom:y+BASE,top:y+HEIGHT});
  }
  return {x,y,z,point,base,volumes,approach:point(0,5.65)};
}
