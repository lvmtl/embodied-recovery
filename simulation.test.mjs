import {test} from 'node:test'
import assert from 'node:assert/strict'
import {create,advance,toggle,trial,finished,policies} from './simulation.js'

const config={seed:3,interval:0,slip:0,types:Object.keys(policies),capacity:24}

test('new obstacle changes path and removing it invalidates adaptive memory',()=>{
  const state=create(config)
  assert.equal(toggle(state,1),true)
  advance(state,config)
  for(const a of state.agents) {
    assert.equal(a.pos,9)
    assert.equal(a.replans,1)
  }
  assert.equal(toggle(state,1),true)
  for (const a of state.agents) {
    a.pos=0
    a.pose=initialPose()
  }
  advance(state,config)
  assert.ok(state.agents[1].memory.includes(1))
  assert.ok(!state.agents[2].memory.includes(1))
})

test('protect occupied cells and reject traps',()=>{
  const state=create(config)
  for (const i of [0,37,70]) assert.equal(toggle(state,i),false)
  assert.ok(toggle(state,9))
  assert.equal(toggle(state,1),false)
})

test('slip holds position and consumes a step',()=>{
  const result=trial({...config,slip:100})
  assert.ok(result.every(a=>a.slips===100 && !a.done))
})

test('dynamic trials are deterministic and never walk through walls',()=>{
  for(let seed=0;seed<60;seed++) {
    const options={...config,interval:3,capacity:4,slip:12,seed}
    const state=create(options)
    while (!finished(state)) {
      advance(state,options)
      for (const a of state.agents) assert.ok(!state.walls.includes(a.pos))
      assert.ok(state.agents[2].memory.length<=4)
    }
    assert.deepEqual(state.agents.map(a=>a.steps),trial(options).map(a=>a.steps))
  }
})

import {readFileSync} from 'node:fs'
import {advanceWithModel} from './simulation.js'
import {promptFor,requestChoice} from './model.js'

test('recorded model choices replay on the exact same robot observations',async()=>{
  const recording=JSON.parse(readFileSync(new URL('decisions.json',import.meta.url)))
  for (const seed of recording.seeds) {
    const episode={...config,types:[...config.types,'llm','feedback'],interval:5,slip:10,seed}
    const state=create(episode)
    const decisions=recording.episodes[seed]
    let i=0
    while (!finished(state)) {
      await advanceWithModel(state,episode,query=>{
        assert.equal(promptFor(query),decisions[i].prompt)
        return decisions[i++].letter
      })
      assert.ok(state.agents.every(a=>!state.walls.includes(a.pos)))
    }
    assert.equal(i,decisions.length)
    assert.equal(state.agents[3].decisions.length,i)
  }
})

test('choice changes the first move and errors do not trigger a substitute policy',async()=>{
  const options={...config,types:['llm']}
  const a=create(options),b=create(options)
  await advanceWithModel(a,options,()=> 'A')
  await advanceWithModel(b,options,()=> 'B')
  assert.notEqual(a.agents[0].pos,b.agents[0].pos)
  await assert.rejects(advanceWithModel(create(options),options,()=> 'D'))
})

test('chat completions accepts a single valid option and rejects malformed feedback',async t=>{
  const query={pos:0,goal:70,choices:[{direction:'east',steps:14,revisits:0},{direction:'south',steps:14,revisits:0}]}
  const settings={endpoint:'https://example.invalid/v1/chat/completions',model:'test'}
  let content='A'
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content}}]}))
  const signal=new AbortController().signal
  assert.equal(await requestChoice(query,settings,signal),'A')
  content='C'
  await assert.rejects(requestChoice(query,settings,signal))
  content='A or B'
  await assert.rejects(requestChoice(query,settings,signal))
})

import {center,drive,initialPose,interpolate,scan} from './robot.js'

test('range sensors, collision rejection and turn-in-place wheel kinematics',()=>{
  const start=initialPose()
  assert.deepEqual(scan(start,[1,9,10,2]),[1,9])
  assert.equal(drive(start,9,[9]),null)
  assert.equal(drive(start,10,[]),null)
  const end=drive(start,9,[1])
  const halfway=interpolate(start,end,0.2)
  assert.equal(halfway.z,start.z)
  assert.equal(halfway.left,-halfway.right)
  assert.deepEqual(interpolate(start,end,1),end)
  assert.equal(end.z,-3)
})

test('all policies reach the same cell centres as their chassis on every tick',()=>{
  const state=create(config)
  while (!finished(state)) {
    advance(state,config)
    for (const a of state.agents) {
      assert.deepEqual({x:a.pose.x,z:a.pose.z},center(a.pos))
    }
  }
})

import {solveLeg,dt} from './physics.js'

test('floor friction and supporting force match the configured mass and gravity',()=>{
  for(const mass of [12,16]) {
    const leg=solveLeg(0.35,3,Infinity,mass)
    assert.ok(Math.abs(leg.normal-mass*9.81)<1)
    assert.ok(Math.abs(leg.friction-mass*9.81*0.35)<0.01)
    assert.equal(leg.peak,0)
    assert.equal(leg.path.length,leg.forces.length+1)
  }
})

test('the same approach hits the box on a slippery surface and brakes on a rough one',()=>{
  const slick=solveLeg(0.15,3,1.56)
  const rough=solveLeg(0.8,3,1.56)
  assert.ok(slick.peak>0)
  assert.equal(rough.peak,0)
  assert.ok(Math.max(...slick.path)>Math.max(...rough.path))
  assert.ok(Math.abs(slick.path.at(-1)-1)<0.006)
  assert.ok(Math.abs(slick.impulse-slick.forces.reduce((sum,pair)=>sum+pair[1]*dt,0))<1e-6)
})

test('physical movement survives replay and is counted once per impact leg',()=>{
  const options={...config,physics:{mu:0.15,speed:3}}
  const state=create(options)
  toggle(state,2)
  advance(state,options)
  for (const a of structuredClone(state).agents) {
    assert.equal(a.impacts,1)
    assert.equal(a.peakForce,a.motion.peak)
    assert.equal(a.driveTime,a.motion.seconds)
    assert.ok(a.totalImpulse>0)
  }
})

const paired={...config,types:['adaptive','feedback'],physics:{mu:0.15,speed:3}}

test('an unexpected impact reduces only the following command',()=>{
  const state=create(paired)
  toggle(state,2)
  advance(state,paired)
  const [c,e]=state.agents
  assert.equal(e.motion.peak,c.motion.peak)
  assert.ok(e.motion.peak>0)
  assert.equal(e.feedback.speed,2)
  assert.equal(e.feedback.lastCommand,3)
  advance(state,paired)
  assert.equal(e.feedback.lastCommand,2)
  assert.notDeepEqual(e.motion.path,c.motion.path)
  assert.deepEqual(c.visited,e.visited)
})

test('slips cut speed to the floor and three stable legs permit recovery',()=>{
  const state=create(paired)
  const e=state.agents[1]
  for(let i=0;i<6;i++) advance(state,{...paired,slip:100})
  assert.equal(e.feedback.speed,1)
  assert.equal(e.feedback.cuts,4)
  for(let i=0;i<3;i++) advance(state,paired)
  assert.equal(e.feedback.speed,1.25)
  assert.equal(e.feedback.recoveries,1)
  assert.equal(create(paired).agents[1].feedback.speed,3)
})

test('feedback reduces impacts without changing the route or slip samples',()=>{
  const options={...paired,interval:5,slip:10}
  let baseline=0,controlled=0
  for (let seed=0;seed<20;seed++) {
    const episode={...options,seed}
    const state=create(episode)
    while (!finished(state)) {
      advance(state,episode)
      const [c,e]=state.agents
      assert.equal(c.pos,e.pos)
      assert.equal(c.slips,e.slips)
      assert.ok(e.feedback.speed>=1 && e.feedback.speed<=3)
    }
    baseline+=state.agents[0].impacts
    controlled+=state.agents[1].impacts
  }
  assert.ok(controlled<baseline)
})

import {diagnose,healthSummary} from './faults.js'

const faults={...paired,fault:{kind:'mixed',start:3,mode:'feedback'}}
test('diagnostics use observations, including valid empty scans',()=>{
  const valid={ranges:[],offset:0,ready:true}
  assert.equal(diagnose(valid),null)
  assert.equal(diagnose({...valid,ranges:null}),'range')
  assert.equal(diagnose({...valid,offset:-0.4}),'drift')
  assert.equal(diagnose({...valid,ready:false}),'motor')
})

test('checks hold the navigation clock and distinguish passive from active recovery',()=>{
  const s=create(faults)
  advance(s,faults)
  advance(s,faults)
  const poses=s.agents.map(a=>a.pose)
  for(let i=0;i<5;i++){
    advance(s,faults)
    assert.equal(s.tick,2)
    assert.deepEqual(s.agents.map(a=>a.pose),poses)
    assert.equal(healthSummary(s.agents[1]).restored,i===0?0:1)
  }
  assert.equal(healthSummary(s.agents[0]).cleared,1)
  while(!finished(s)) advance(s,faults)
  assert.deepEqual(healthSummary(s.agents[1]),{
    faults:3,restored:3,cleared:0,stopped:0,checks:6,diagnoses:'range|drift|motor'})
  assert.equal(healthSummary(s.agents[0]).checks,15)
  assert.equal(s.agents[1].incidents[1].sample.offset,0)
  assert.ok(s.agents.every(a=>a.done))
})

test('drive reboot caps the first actual motion, even after a slip',()=>{
  const c={...paired,fault:{kind:'motor',start:1,mode:'all'}}
  const s=create(c)
  advance(s,c)
  advance(s,c)
  advance(s,{...c,slip:100})
  assert.ok(s.agents[1].restartLimit)
  advance(s,c)
  assert.equal(s.agents[1].feedback.lastCommand,1.25)
  assert.equal(s.agents[1].restartLimit,false)
})

test('a failed redundant scan stops safely and cannot call the model',async()=>{
  const c={...paired,types:['llm','feedback'],fault:{kind:'dual',start:1,mode:'all'}}
  const s=create(c)
  for(let i=0;i<8;i++) await advanceWithModel(s,c,()=>assert.fail())
  assert.ok(finished(s) && s.halted)
  assert.equal(s.tick,0)
  for(const a of s.agents){
    assert.equal(a.pos,0)
    assert.equal(healthSummary(a).stopped,1)
    assert.equal(healthSummary(a).checks,6)
    assert.equal(healthSummary(a).restored,0)
  }
})

test('disabled injection preserves original trajectories',()=>{
  assert.deepEqual(trial({...paired,fault:{kind:'off',start:1}}),trial(paired))
})

test('mixed faults preserve recorded model queries for every replay seed',async()=>{
  const recording=JSON.parse(readFileSync(new URL('decisions.json',import.meta.url)))
  for (const seed of recording.seeds) {
    const c={...faults,seed,types:[...config.types,'llm','feedback'],interval:5,slip:10}
    const s=create(c)
    let calls=0
    while(!finished(s)) await advanceWithModel(s,c,q=>{
      const d=recording.episodes[seed][calls++]
      assert.equal(promptFor(q),d.prompt)
      return d.letter
    })
    assert.equal(calls,recording.episodes[seed].length)
    assert.ok(s.agents.every(a=>a.incidents.length===3))
  }
})

import {run,scenario,evaluate,paired as pairedRate,wilson,csv,arms} from './benchmark.js'

test('benchmark preserves seeds and pairing across profiles and exports',()=>{
  const a=run({count:8,seed:77})
  assert.deepEqual(a,run({count:8,seed:77}))
  assert.equal(csv(a).split('\n').length,57)
  assert.equal(Object.keys(arms).length,7)
  for (const {scene,results} of a.runs) {
    const clean=scenario(77,scene.index,'clean')
    assert.deepEqual({...scene,schedule:[]},clean)
    assert.deepEqual(Object.keys(results),Object.keys(arms))
    assert.equal(results.full.steps,results.speed.steps)
    assert.equal(results.full.onTime,results.speed.onTime)
    assert.ok(results.full.falseActions===0)
  }
  assert.throws(()=>run({count:0}))
  assert.throws(()=>run({profile:'unknown'}))
})

test('false alerts, failed repairs and natural expiry are scored separately',()=>{
  const base=scenario(42,0,'clean')
  const inject=(event,arm='full')=>evaluate({...base,schedule:[{kind:'motor',step:1,...event}]},arm,45)
  const alert={alarm:true,duration:1}
  assert.equal(inject(alert).attempts,0)
  assert.equal(inject(alert,'instant').falseActions,1)
  assert.equal(inject(alert,'instant').repairs,0)
  const failed=inject({duration:7,failed:true})
  assert.equal(failed.stops,1)
  assert.equal(failed.cycles,7)
  assert.equal(failed.delivered,false)
  assert.equal(inject({duration:5,failed:true}).cleared,1)
  assert.equal(inject({duration:5,failed:true}).repairs,0)
})

test('ablations disable only their own action, retries count against budget',()=>{
  for(const kind of ['range','drift','motor']){
    const scene={...scenario(9,1,'clean'),schedule:[{kind,step:1,duration:7,bias:-0.4}]}
    const full=evaluate(scene,'full',150)
    assert.equal(full.repairs,1)
    assert.equal(full.cycles,full.steps+4)
    assert.equal(evaluate(scene,kind,150).stops,1)
    assert.equal(evaluate(scene,'wait',150).attempts,0)
    assert.equal(evaluate(scene,kind==='range'?'motor':'range',150).repairs,1)
    assert.equal(evaluate(scene,'full',full.cycles-1).onTime,false)
    assert.equal(evaluate(scene,'full',full.cycles).onTime,full.delivered)
  }
})

test('intervals cover boundary rates and respect paired direction',()=>{
  assert.equal(wilson(0,10)[0],0)
  assert.equal(wilson(10,10)[1],1)
  assert.ok(Math.abs(wilson(50,100)[0]-0.40383)<0.00001)
  const comparison=pairedRate(40,10,100)
  assert.equal(comparison.delta,0.3)
  assert.ok(comparison.ci[0]>0 && comparison.ci[1]>0.3)
  assert.ok(pairedRate(0,0,100).ci[0]<0)
})

test('no faults gives identical outcomes with and without automatic repairs',()=>{
  const report=run({count:8,profile:'clean'})
  for(const {results:{full,wait}} of report.runs) {
    assert.deepEqual({...full,arm:'wait'},wait)
    assert.equal(full.checks,0)
  }
})
