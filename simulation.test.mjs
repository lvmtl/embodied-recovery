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
  for (const a of state.agents) a.pos=0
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
    const episode={...config,types:[...config.types,'llm'],interval:5,slip:10,seed}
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
