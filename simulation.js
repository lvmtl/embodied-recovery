import {checkpoint,healthSummary} from './faults.js'
import {traverse} from './physics.js'
// A tick represents one action. All agents observe the same terrain before moving.
import {size,initialPose,drive,scan} from './robot.js'
export {size}
export const limit = 100, pickup = 70, delivery = 37
export const policies = {reactive:'Reactive', fixed:'Static memory', adaptive:'Adaptive memory'}
const cells = Array.from({length:size*size}, (_,i)=>i)
const adjacent = cells.map(i => [i-size,i+1,i+size,i-1].filter(j =>
  j>=0 && j<cells.length && Math.abs(j%size-i%size)<=1))

function random(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(1664525,state) + 1013904223) >>> 0
    return state / 4294967296
  }
}

export function route(start, goal, walls) {
  const queue = [start], parent = new Map([[start,null]])
  for (const cell of queue) {
    if (cell === goal) {
      const path = []
      for (let p=goal; p!==null; p=parent.get(p)) path.push(p)
      return path.reverse()
    }
    for (const next of adjacent[cell]) {
      if (walls.has(next) || parent.has(next)) continue
      parent.set(next,cell)
      queue.push(next)
    }
  }
  return []
}

// Keep planning identical to adaptive memory. Only completed observations
// influence the next command. No map lookahead or surface coefficient is used.
const adaptive = a => a.type==='adaptive' || a.type==='feedback'
function updateSpeed(a,leg,note) {
  const f=a.feedback
  if (!f) return
  const previous=f.speed
  const over=leg ? Math.max(0,...leg.path.map(x=>x-1)) : null
  f.overshoot=over
  f.lastCommand=leg ? previous : null
  if (!leg || leg.peak>0 || over>0.065) {
    const impact=leg?.peak>0
    f.reason=!leg?'Slip':impact?'Impact':'Overshoot'
    const reduction=impact ? 1 : !leg || over>0.10 ? 0.5 : 0.25
    f.speed=Math.max(1,previous-reduction)
    f.stable=0
  } else {
    f.stable=over<0.035 ? f.stable+1 : 0
    f.reason='Holding speed'
    if (f.stable>=3 && previous<f.limit) {
      f.speed=Math.min(f.limit,previous+0.25)
      f.stable=0
      f.reason='Three stable legs'
    }
  }
  if (f.speed===previous) return
  if (f.speed<previous) f.cuts++
  else f.recoveries++
  note(f.reason+' · '+previous.toFixed(2)+' → '+f.speed.toFixed(2)+' m/s')
}

function agent(type) {
  return {type,pose:initialPose(),pos:0,goal:pickup,visited:[0],memory:[],steps:0,slips:0,
    motion:null,impacts:0,peakForce:0,driveTime:0,totalImpulse:0,
    replans:0,done:false,status:'To pickup',plan:[],seen:[]}
}

function sense(a,walls,capacity) {
  if (a.done) return
  const local = adjacent[a.pos]
  const before = a.memory
  const hits=scan(a.pose,walls)
  const visible=local.filter(i=>hits.includes(i))
  if (a.type==='reactive') a.memory = visible
  if (a.type==='fixed') a.memory = [...new Set([...before,...visible])]
  if (adaptive(a) || a.type==='llm') {
    // Re-observing a free square invalidates an old obstacle immediately.
    a.memory = [...before.filter(i=>!local.includes(i)),...visible].slice(-capacity)
  }
  a.seen = local
  if (a.type!=='llm') a.plan = route(a.pos,a.goal,new Set(a.memory))
  return before.filter(i=>!a.memory.includes(i) && local.includes(i)).length
}

export function create(config) {
  const rand = random(config.seed)
  const walls = cells.filter(i=> i%9>0 && i%9<8 && i>8 && i<72 &&
    i!==pickup && i!==delivery && rand()<0.30)
  const state = {tick:0,walls,changes:[],edits:[],agents:config.types.map(agent),
    events:[{time:0,text:'Map ready. Robots start in the upper left.'}]}
  for (const a of state.agents) {
    if (a.type==='feedback') {
      const limit=config.physics?.speed ?? 3
      a.feedback={limit,speed:limit,stable:0,cuts:0,recoveries:0,reason:'Awaiting data'}
    }
    sense(a,walls,config.capacity)
  }
  return state
}

function log(s,text) {
  s.events.unshift({time:s.tick,text})
}

// Reject changes that would trap a robot or disconnect the delivery task.
export function toggle(s,i,manual=true) {
  if (!cells.includes(i) || [0,pickup,delivery].includes(i) || s.agents.some(a=>a.pos===i)) return false
  const walls = new Set(s.walls)
  if (!walls.delete(i)) {
    walls.add(i)
    if (![0,...s.agents.map(a=>a.pos)].every(p=>route(p,pickup,walls).length) ||
        !route(pickup,delivery,walls).length) return false
  }
  s.walls = [...walls]
  s.changes = s.changes.filter(j=>j!==i)
  if (walls.has(i)) s.changes.push(i)
  if (manual) s.edits.push({time:s.tick,cell:i})
  log(s,(manual?'Manual edit · ':'Terrain change · ')+(walls.has(i)?'Added ':'Removed ')+'obstacle · Row '+(Math.floor(i/9)+1)+' · Column '+(i%9+1))
  return true
}

function changeTerrain(s,config) {
  if (!config.interval || s.tick%config.interval) return
  const rand = random(config.seed ^ Math.imul(s.tick,2654435761))
  if (s.changes.length && s.tick%(3*config.interval)===0) {
    toggle(s,s.changes[0],false)
    return
  }
  // Use a common candidate sequence, independent of either agent's planned path.
  const first = s.tick===config.interval && config.interval<=8 ? config.interval : Math.floor(rand()*81)
  for (let j=0;j<81;j++) if (toggle(s,(first+17*j)%81,false)) return
}

export function finished(s) {
  return !!s.halted || s.tick>=limit || s.agents.every(a=>a.done)
}

function* selectRoute(a,note) {
  if (a.plan.length>1 && !a.plan.some(i=>a.memory.includes(i))) return
  const paths=[]
  const choices=[]
  for (const cell of adjacent[a.pos]) {
    if (a.memory.includes(cell)) continue
    const path=route(cell,a.goal,new Set([...a.memory,a.pos]))
    if (!path.length) continue
    paths.push([a.pos,...path])
    const direction=({1:'east','-1':'west',9:'south','-9':'north'})[cell-a.pos]
    choices.push({direction,steps:path.length,revisits:path.filter(i=>a.visited.includes(i)).length})
  }
  if (paths.length<2) {
    a.plan=paths[0] || []
    return
  }
  const query={pos:a.pos,goal:a.goal,choices}
  const letter=yield query
  const index='ABCD'.indexOf(letter)
  if (!paths[index]) throw Error('Invalid model choice')
  a.plan=paths[index]
  a.decisions.push({step:a.steps,query,letter})
  note('Model chose '+letter+' · '+choices[index].direction+' · Estimate '+choices[index].steps+' steps')
}

function* tick(s,config) {
  if (finished(s)) return
  if (checkpoint(s,config,text=>log(s,text))) return
  s.tick++
  changeTerrain(s,config)
  const slip = random(config.seed ^ Math.imul(s.tick,2246822519))()<config.slip/100
  for (const [index,a] of s.agents.entries()) {
    a.motion=null
    if (a.done) continue
    const note = text => log(s,String.fromCharCode(65+index)+' · '+text)
    a.steps++
    const expected = a.plan[1]
    const cleared = sense(a,s.walls,config.capacity)
    if (cleared && adaptive(a)) note('Removed stale obstacles after a new scan')
    if (a.pos===a.goal) {
      if (a.goal===pickup) {
        a.goal=delivery
        a.status='Picked up'
        note('Parcel collected. Heading to delivery.')
      } else {
        a.done=true
        a.status='Delivered'
        a.plan=[]
        note('Delivery complete')
      }
    } else {
      if (a.type==='llm') {
        a.decisions ??= []
        while (!route(a.pos,a.goal,new Set(a.memory)).length && a.memory.some(i=>!a.seen.includes(i))) {
          a.memory.shift()
        }
        yield* selectRoute(a,note)
      }
      if (adaptive(a) && !a.plan.length) {
        // Relax stale constraints, oldest first, preserving the current view.
        while (!a.plan.length && a.memory.some(i=>!a.seen.includes(i))) {
          a.memory.shift()
          a.plan=route(a.pos,a.goal,new Set(a.memory))
        }
        note('No route. Releasing old observations one at a time.')
      }
      const next = a.plan[1]
      a.status=a.goal===pickup?'To pickup':'To delivery'
      if (expected!==undefined && expected!==next && next!==undefined) {
        a.replans++
        a.status='Rerouting'
        note('Changed route after a new observation')
      }
      if (next===undefined) a.status='Waiting for a route'
      else if (slip) {
        a.slips++
        updateSpeed(a,null,note)
        a.status='Slip · Retrying'
        note('Move failed. Holding position for retry.')
      } else {
        const pose=drive(a.pose,next,s.walls)
        if (!pose) throw Error('Collision or unreachable target')
        const physics=config.physics || {mu:0.35,speed:3}
        const requested=a.feedback?.speed ?? physics.speed
        const command={...physics,speed:a.restartLimit ? Math.min(1.25,requested) : requested}
        if (a.restartLimit) {
          note('Test drive after restart · '+command.speed+' m/s')
          a.restartLimit=false
        }
        const leg=traverse(a.pos,next,s.walls,a.goal===delivery,command)
        updateSpeed(a,leg,note)
        if (a.feedback) a.feedback.lastCommand=command.speed
        a.motion=leg
        a.driveTime+=leg.seconds
        a.totalImpulse+=leg.impulse
        a.peakForce=Math.max(a.peakForce,leg.peak)
        if (leg.peak>0) {
          a.impacts++
          a.status='Correcting after impact'
          note('Peak impact '+leg.peak.toFixed(0)+' N · Impulse '+leg.impulse.toFixed(2)+' N·s')
        }
        a.pose=pose
        a.pos=next
        a.visited.push(next)
        a.plan.shift()
      }
    }
    if (!a.done && s.tick===limit) a.status='Timed out'
    // Preserve the predicted next move so the next observation can correct it.
    if (!a.done && a.status==='Picked up') sense(a,s.walls,config.capacity)
  }
}

export function advance(s,config) {
  if (config.types.includes('llm')) throw Error('Use advanceWithModel for LLM comparisons')
  tick(s,config).next()
}

// Callers own a disposable frame. Publish it only after all decisions succeed.
export async function advanceWithModel(s,config,choose) {
  const moves=tick(s,config)
  let step=moves.next()
  while (!step.done) step=moves.next(await choose(step.value))
}

export function trial(config) {
  const s=create(config)
  while (!finished(s)) advance(s,config)
  return s.agents.map(a=>summary(a,config.seed))
}

export function summary(a,seed) {
  const {type,done,steps,replans,slips,driveTime,impacts,peakForce,totalImpulse}=a
  return {...healthSummary(a),seed,type,done,steps,replans,slips,driveTime,impacts,peakForce,totalImpulse,cuts:a.feedback?.cuts ?? 0,recoveries:a.feedback?.recoveries ?? 0,calls:a.decisions?.length || 0}
}
