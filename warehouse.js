import * as T from './three.module.min.js'
import {center,interpolate,wallHeight,axle,wheelRadius} from './robot.js'
import {pickup,delivery} from './simulation.js'

const cube=new T.BoxGeometry()
const drum=new T.CylinderGeometry(1,1,1,24)
const paint=new T.MeshStandardMaterial({roughness:0.8})
const ink='#233238', white='#f7fbfa'

export function warehouse(canvas,edit,onCamera) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true})
  renderer.setPixelRatio(Math.min(2,devicePixelRatio))
  const scene=new T.Scene()
  const camera=new T.OrthographicCamera(-6,6,6,-6,0.1,80)
  const sun=new T.DirectionalLight(0xfff4db,2.15)
  sun.position.set(-4,9,5)
  scene.add(new T.HemisphereLight(0xf4fbff,0xaab7be,1.9),sun)
  const blocks=new T.InstancedMesh(cube,paint,1100)
  const wheels=new T.InstancedMesh(drum,paint,100)
  const pickable=[]
  scene.add(blocks,wheels)
  const shape=new T.Object3D()
  const tint=new T.Color()

  function part(mesh,x,y,z,w,h,d,color,parent,spin=0) {
    shape.position.set(x,y,z)
    shape.scale.set(w,h,d)
    shape.rotation.set(spin,0,mesh===wheels?Math.PI/2:0)
    shape.updateMatrix()
    if (parent) shape.matrix.premultiply(parent)
    mesh.setMatrixAt(mesh.count,shape.matrix)
    mesh.setColorAt(mesh.count++,tint.set(color))
  }
  const box=(...args)=>part(blocks,...args)
  function crate(x,y,z,scale,parent) {
    box(x,y,z,scale,scale*0.8,scale,'#efa728',parent)
    box(x,y,z,scale*0.22,scale*0.82,scale*1.01,'#fff0ac',parent)
  }

  function ground(agent,state,opts) {
    blocks.count=0
    pickable.length=0
    box(0,-0.22,0,9.18,0.35,9.18,'#475856')
    for(let i=0;i<81;i++) {
      const {x,z}=center(i)
      pickable[blocks.count]=i
      box(x,-0.045,z,0.975,0.09,0.975,i%2?'#e6ebe7':'#eef2ee')
      if(state.walls.includes(i)) {
        const h=wallHeight(i)
        const dynamic=state.changes.includes(i)
        box(x+0.05,0.009,z-0.04,0.94,0.014,0.96,'#bac8c5')
        pickable[blocks.count]=i
        box(x,h/2,z,0.88,h,0.88,dynamic?'#d55d24':'#374849')
        pickable[blocks.count]=i
        box(x,h,z,0.86,0.045,0.86,dynamic?'#ff9b43':'#657778')
        for(const offset of [-0.29,0.29]) box(x+offset,h+0.03,z,0.045,0.015,0.75,dynamic?'#ffdd98':'#829393')
      }
      if(opts.memory && agent.memory.includes(i)) {
        const y=state.walls.includes(i)?wallHeight(i)+0.05:0.03
        box(x,y,z,0.28,0.035,0.28,ink)
        box(x,y+0.025,z,0.18,0.035,0.18,white)
      }
    }
    const flag=center(delivery), parcel=center(pickup)
    box(flag.x,0.035,flag.z,0.88,0.05,0.88,'#9bc4ff')
    box(flag.x-0.32,0.64,flag.z-0.32,0.055,1.27,0.055,ink)
    box(flag.x-0.05,1.1,flag.z-0.32,0.52,0.37,0.06,'#2460ee')
    box(parcel.x,0.04,parcel.z,0.86,0.06,0.86,'#f6d484')
    if(agent.goal===pickup) crate(parcel.x,0.34,parcel.z,0.62)
    if(agent.done) crate(flag.x+0.28,0.25,flag.z+0.25,0.38)
    function line(path,plan) {
      for(let i=1;i<path.length;i++) {
        const a=center(path[i-1]), b=center(path[i])
        const dx=b.x-a.x, dz=b.z-a.z
        const n=plan?3:1
        for(let k=0;k<n;k++) {
          const t=(k+0.5)/n
          const length=plan?0.21:1.02
          box(a.x+dx*t,plan?0.048:0.024,a.z+dz*t,dx?length:0.105,0.023,dz?length:0.105,opts.color)
        }
      }
    }
    if(opts.trail) line(agent.visited,false)
    if(opts.plan) line(agent.plan,true)
    return blocks.count
  }

  const body=new T.Object3D()
  function robot(pose,agent,color) {
    wheels.count=0
    body.position.set(pose.x,pose.y,pose.z)
    body.rotation.y=pose.yaw
    body.updateMatrix()
    const m=body.matrix
    box(0,0.08,0,0.54,0.22,0.64,ink,m)
    box(0,0.26,0,0.62,0.22,0.66,color,m)
    box(0,0.44,0.13,0.54,0.22,0.32,white,m)
    box(0,0.45,0.30,0.46,0.165,0.04,ink,m)
    for(const side of [-1,1]) {
      const spin=side===-1?pose.left:pose.right
      const x=side*axle/2
      part(wheels,x,0,0,wheelRadius,0.12,wheelRadius,ink,m)
      part(wheels,x+side*0.064,0,0,0.084,0.025,0.084,white,m)
      box(x+side*0.08,0,0,0.02,0.125,0.035,color,m,spin)
      box(0.115*side,0.45,0.325,0.062,0.085,0.02,'#7bfffa',m)
    }
    box(0,0.58,0.13,0.22,0.07,0.18,color,m)
    if(agent.goal===delivery && !agent.done) crate(0,0.52,-0.2,0.35,m)
    for(const mesh of [blocks,wheels]) {
      mesh.instanceMatrix.needsUpdate=true
      mesh.instanceColor.needsUpdate=true
      mesh.boundingSphere=null
    }
  }

  let pose,agent,opts,baseCount,raf,drag
  function paintFrame() {
    if (!pose || !canvas.clientWidth) return
    const {yaw,tilt,zoom,follow}=opts.camera
    const ratio=canvas.clientWidth/canvas.clientHeight
    const span=9.5*(Math.abs(Math.cos(yaw))+Math.abs(Math.sin(yaw)))
    const height=(follow?5.8:Math.max(span/ratio,span*Math.sin(tilt)+1.35))/zoom
    camera.top=height/2
    camera.bottom=-camera.top
    camera.right=height*ratio/2
    camera.left=-camera.right
    const focus=new T.Vector3(follow?pose.x:0,0.32,follow?pose.z:0)
    camera.position.setFromSphericalCoords(24,Math.PI/2-tilt,yaw).add(focus)
    camera.lookAt(focus)
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
  }
  function resize() {
    if(canvas.clientWidth) renderer.setSize(canvas.clientWidth,canvas.clientHeight,false)
    paintFrame()
  }
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  const ray=new T.Raycaster()
  function pick(e) {
    const rect=canvas.getBoundingClientRect()
    ray.setFromCamera({x:2*(e.clientX-rect.left)/rect.width-1,y:1-2*(e.clientY-rect.top)/rect.height},camera)
    const hit=ray.intersectObject(blocks).find(h=>pickable[h.instanceId]!==undefined)
    if(hit) edit(pickable[hit.instanceId])
  }
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId)
    drag={x:e.clientX,y:e.clientY,...opts.camera}
  }
  canvas.onpointermove=e=>{
    if (!drag) return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if(Math.hypot(dx,dy)>5) drag.moved=true
    if(drag.moved) onCamera({yaw:drag.yaw-dx*0.012,tilt:Math.max(0.38,Math.min(1.52,drag.tilt+dy*0.01))})
  }
  canvas.onpointerup=e=>{
    if(drag && !drag.moved) pick(e)
    drag=null
  }
  canvas.onpointercancel=()=>{drag=null}
  return {
    camera:paintFrame,
    update(a,state,options,duration) {
      cancelAnimationFrame(raf)
      agent=a
      opts=options
      baseCount=ground(a,state,opts)
      const from=pose || a.pose
      const start=performance.now()
      function frame(now) {
        const t=duration?Math.min(1,(now-start)/duration):1
        pose=interpolate(from,a.pose,t,a.motion?.path)
        blocks.count=baseCount
        robot(pose,a,opts.color)
        paintFrame()
        if (t<1) raf=requestAnimationFrame(frame)
      }
      frame(start)
    },
    dispose() {
      observer.disconnect()
      cancelAnimationFrame(raf)
      blocks.dispose()
      wheels.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
}
