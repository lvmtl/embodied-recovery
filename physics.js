// Each cardinal leg starts at rest. Rotate it onto +X so equivalent lanes
// share a deterministic solution without serializing a mutable physics world.
import {World,Body,Plane,Sphere,Box,Vec3,Material,ContactMaterial} from './cannon-es.js'
import {radius,center} from './robot.js'

export const dt=1/120
const cache=new Map()

export function solveLeg(mu,speed,clearance,mass=12) {
  const key=[mu,speed,clearance,mass].join('/')
  if (cache.has(key)) return cache.get(key)
  const world=new World({gravity:new Vec3(0,-9.81,0)})
  // The solver clamps friction impulses, so supply g * dt for the Coulomb limit.
  world.frictionGravity=new Vec3(0,-9.81*dt,0)
  const tire=new Material(), floor=new Material(), bumper=new Material()
  world.addContactMaterial(new ContactMaterial(tire,floor,{friction:mu,restitution:0}))
  world.addContactMaterial(new ContactMaterial(tire,bumper,{friction:0,restitution:0.12}))
  const ground=new Body({mass:0,shape:new Plane(),material:floor})
  ground.quaternion.setFromEuler(-Math.PI/2,0,0)
  const cart=new Body({mass,shape:new Sphere(radius),fixedRotation:true,material:tire,
    linearDamping:0,position:new Vec3(0,radius,0)})
  const wall=new Body({mass:0,shape:new Box(new Vec3(0.44,0.6,0.44)),
    material:bumper,position:new Vec3(Number.isFinite(clearance)?clearance+0.44:0,0.6,0)})
  world.addBody(ground)
  world.addBody(cart)
  if (Number.isFinite(clearance)) world.addBody(wall)
  let braking=false,correcting=false,peak=0,friction=0,impulse=0,normal=0
  const path=[0],forces=[]
  for (let k=0;k<600;k++) {
    const x=cart.position.x, v=cart.velocity.x
    if (x>=0.72) braking=true
    if (braking && (v<0.06 || x>=1)) correcting=true
    // Fixed approach speed, coast on the actual surface, then servo into dock.
    const target=correcting ? Math.max(-0.85,Math.min(0.85,9*(1-x))) : speed
    const effort=mass*(target-v)/dt
    const resistance=mass*mu*9.81*Math.sign(target)
    cart.force.x=braking && !correcting ? 0 :
      Math.max(-200,Math.min(200,effort+resistance))
    world.step(dt)
    path.push(cart.position.x)
    let contact=0,drag=0
    for (const c of world.contacts) {
      if (c.bi===wall || c.bj===wall) {
        contact+=c.multiplier
        peak=Math.max(peak,c.multiplier)
        impulse+=c.multiplier*dt
      } else normal=Math.max(normal,c.multiplier)
    }
    for (const f of world.frictionEquations) {
      drag+=f.multiplier*f.t.x
    }
    friction=Math.max(friction,Math.abs(drag))
    forces.push([Math.abs(drag),contact])
    if (correcting && Math.abs(cart.position.x-1)<0.006 && Math.abs(cart.velocity.x)<0.06) break
  }
  if (Math.abs(cart.position.x-1)>=0.006) throw Error('The robot could not dock within five seconds.')
  const result={path,forces,peak,friction,normal,impulse,seconds:(path.length-1)*dt}
  if (cache.size>=1024) cache.clear()
  cache.set(key,result)
  return result
}

export function traverse(start,end,walls,loaded,settings) {
  const a=center(start),b=center(end)
  const dx=b.x-a.x,dz=b.z-a.z
  const beyond=end+(end-start)
  const edge=Math.abs(b.x+dx)>4 || Math.abs(b.z+dz)>4
  const clearance=edge ? 1.5 : walls.includes(beyond) ? 1.56 : Infinity
  return solveLeg(settings.mu,settings.speed,clearance,loaded?16:12)
}
