// Only robot observations and candidate summaries enter the prompt.
export function promptFor({pos,goal,choices}) {
  const lines = choices.map(({direction,steps,revisits},i)=>
    `${'ABCD'[i]}: ${direction}, ${steps} steps, ${revisits} revisits`)
  return [
    'Choose one route for a delivery robot on a 9x9 grid. Coordinates are x,y from top left.',
    `Start ${pos%9},${Math.floor(pos/9)}. Target ${goal%9},${Math.floor(goal/9)}.`,
    'Prefer fewer steps and fewer previously visited cells. Avoid loops.',
    ...lines, 'Return only the chosen letter.'
  ].join('\n')
}

export async function requestChoice(query,settings,signal) {
  const {model,endpoint,key}=settings
  const url=new URL(endpoint)
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if ((!local && url.protocol!=='https:') || !['http:','https:'].includes(url.protocol) ||
      url.username || url.password || url.search || url.hash || !model.trim()) {
    throw Error('Enter a model name and an HTTPS endpoint. Local endpoints can use HTTP.')
  }
  const prompt=promptFor(query)
  const headers={'Content-Type':'application/json'}
  if (key) headers.Authorization='Bearer '+key
  const native=url.pathname.endsWith('/api/generate')
  const letters='ABCD'.slice(0,query.choices.length)
  const body=native ? {
    model,stream:false,raw:true,
    prompt:'<|begin▁of▁sentence|><|User|>'+prompt+'<|Assistant|><think>\n\n</think>\n\n',
    format:{type:'string',enum:[...letters]},options:{temperature:0,num_predict:8}
  } : {model,stream:false,messages:[{role:'user',content:prompt}],max_tokens:256}
  const response=await fetch(url,{method:'POST',headers,redirect:'error',credentials:'omit',
    signal:AbortSignal.any([signal,AbortSignal.timeout(60000)]),body:JSON.stringify(body)})
  if (!response.ok) throw Error('Model endpoint returned HTTP '+response.status+'. Check the URL, quota and credentials.')
  const data=await response.json()
  const text=native ? data.response : data.choices?.[0]?.message?.content
  const letter=typeof text==='string' && text.trim().match(/^"?([A-D])"?[.]?$/i)?.[1]?.toUpperCase()
  if (!letter || !letters.includes(letter)) throw Error('Invalid model response. Paused. Retry or change models.')
  return letter
}
