import {run} from './benchmark.js'
onmessage=({data})=>{
  try {
    const report=run(data,completed=>postMessage({completed}))
    postMessage({report})
  } catch(error) { postMessage({error:error.message}) }
}
