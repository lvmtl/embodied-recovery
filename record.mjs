// Recreate the public decision fixture using local Ollama.
import {writeFile} from 'node:fs/promises'
import {create,finished,advanceWithModel,policies} from './simulation.js'
import {requestChoice,promptFor} from './model.js'

const settings={endpoint:'http://127.0.0.1:11434/api/generate',model:'deepseek-r1:1.5b'}
const recording={model:settings.model,seeds:[3,4,5,6,7],interval:5,capacity:24,slip:10,episodes:{}}
for (const seed of recording.seeds) {
  const config={...recording,seed,types:[...Object.keys(policies),'llm']}
  const state=create(config)
  const decisions=[]
  while (!finished(state)) {
    await advanceWithModel(state,config,async query=>{
      const letter=await requestChoice(query,settings,new AbortController().signal)
      decisions.push({prompt:promptFor(query),letter})
      return letter
    })
  }
  recording.episodes[seed]=decisions
  console.log(seed,decisions.length,state.agents.map(a=>a.steps))
}
await writeFile('decisions.json',JSON.stringify(recording,null,2)+'\n')
