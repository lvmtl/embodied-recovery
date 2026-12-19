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
