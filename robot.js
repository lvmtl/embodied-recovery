// Warehouse coordinates in metres, +Y up. Yaw zero points along +Z.
export const size=9, radius=0.41, axle=0.61, wheelRadius=0.15
export const center=i=>({x:i%size-4,z:Math.floor(i/size)-4})
export const initialPose=()=>({x:-4,y:wheelRadius,z:-4,yaw:Math.PI/2,left:0,right:0})
export const wallHeight=i=>0.74+(i%3)*0.1

// The four axis-aligned range sensors only report the first metre.
export function scan(pose,walls) {
  const hits=[]
  for (const i of walls) {
    const box=center(i)
    const dx=Math.abs(box.x-pose.x), dz=Math.abs(box.z-pose.z)
    if (pose.y+0.25<=wallHeight(i) && Math.min(dx,dz)<=0.44 && Math.max(dx,dz)<=1.44) hits.push(i)
  }
  return hits
}

// Swept chassis footprint for cardinal motion between adjacent waypoints.
export function drive(pose,cell,walls) {
  const end=center(cell)
  const dx=end.x-pose.x, dz=end.z-pose.z
  if (cell<0 || cell>=81 || !Number.isInteger(cell) || Math.abs(dx)+Math.abs(dz)!==1) return null
  for (const i of walls) {
    const box=center(i)
    const gapX=Math.max(0,Math.abs(box.x-pose.x-dx/2)-Math.abs(dx)/2-0.44)
    const gapZ=Math.max(0,Math.abs(box.z-pose.z-dz/2)-Math.abs(dz)/2-0.44)
    if (gapX*gapX+gapZ*gapZ<radius*radius) return null
  }
  const delta=Math.atan2(dx,dz)-pose.yaw
  const turn=Math.atan2(Math.sin(delta),Math.cos(delta))
  return {...end,y:wheelRadius,yaw:pose.yaw+turn,
    left:pose.left+(1+turn*axle/2)/wheelRadius,
    right:pose.right+(1-turn*axle/2)/wheelRadius}
}

export function interpolate(from,to,t,path) {
  const turn=to.yaw-from.yaw
  const fraction=Math.abs(turn)>0.001 ? 0.33 : 0
  const rot=fraction ? Math.min(t/fraction,1) : 1
  let travel=Math.max(0,(t-fraction)/(1-fraction))
  if (path && travel<1) {
    const sample=travel*(path.length-1)
    const i=Math.floor(sample)
    travel=path[i]+(path[i+1]-path[i])*(sample-i)
  }
  const spin=turn*axle/(2*wheelRadius)*(rot-travel)
  const mix=key=>from[key]+(to[key]-from[key])*travel
  return {x:mix('x'),y:to.y,z:mix('z'),yaw:from.yaw+turn*rot,
    left:mix('left')+spin,right:mix('right')-spin}
}
