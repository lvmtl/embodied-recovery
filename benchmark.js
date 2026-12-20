// Each arm gets a separate world. Controllers cannot consume scenario RNG.
import {create,advance,finished,summary} from './simulation.js'

export const arms={
  full:'Full recovery',instant:'Immediate action',range:'No backup sensor',drift:'No recalibration',
  motor:'No drive restart',speed:'No speed feedback',wait:'Wait only'
}
export const profiles={standard:'Standard',stress:'Stress',clean:'No faults'}
export const defaults={seed:42,count:1000,profile:'standard',deadline:45}

function mix(x) {
  x=Math.imul(x^(x>>>16),0x7feb352d)
  x=Math.imul(x^(x>>>15),0x846ca68b)
  return (x^(x>>>16))>>>0
}

export function scenario(seed,index,profile) {
  const map=mix(seed+index)
  let state=map^0x5ea91f04
  const draw=()=>mix(state+=0x9e3779b9)/4294967296
  const pick=list=>list[Math.floor(draw()*list.length)]
  const physics={mu:pick([0.1,0.2,0.35,0.5,0.7]),speed:3}
  const slip=pick([0,5,10,15,20])
  const stress=profile==='stress'
  const n=profile==='clean'?0:stress?4:1+Math.floor(draw()*3)
  const schedule=[]
  for(let i=0;i<n;i++) {
    const step=1+5*i+Math.floor(draw()*5)
    const x=draw()
    const alarm=x<0.15
    const kind=alarm?'motor':x<(stress?0.25:0.18)?'dual':pick(['range','motor','drift'])
    const duration=alarm?1:kind==='dual'?null:(stress?4:2)+Math.floor(draw()*6)
    schedule.push({step,kind,alarm,duration,bias:pick([-0.4,-0.2,0.2,0.4]),
      failed:draw()<(stress?0.35:0.15)})
  }
  return {index,map,physics,slip,schedule}
}

export function evaluate(scene,arm,deadline) {
  const config={seed:scene.map,physics:scene.physics,slip:scene.slip,interval:5,capacity:24,
    types:[arm==='speed'?'adaptive':'feedback'],
    fault:{schedule:scene.schedule,disabled:arm,confirm:arm==='instant'?1:2,
      mode:arm==='wait'?'none':'all'}}
  const world=create(config)
  while(!finished(world)) advance(world,config)
  const a=world.agents[0], r=summary(a,scene.map)
  const incidents=a.incidents || []
  const attempts=incidents.filter(e=>e.action)
  const cycles=r.steps+r.checks+attempts.length
  const onTime=r.done && cycles<=deadline
  return {index:scene.index,arm,delivered:r.done,onTime,safe:onTime && !r.impacts,
    cycles,steps:r.steps,checks:r.checks,attempts:attempts.length,
    falseActions:attempts.filter(e=>e.alarm).length,stops:r.stopped,
    impacts:r.impacts,driveSeconds:r.driveTime,repairs:r.restored,cleared:r.cleared,
    events:incidents.map(e=>({step:e.step,diagnosis:e.diagnosis,action:e.action || null,
      result:e.result,checks:e.checks}))}
}

export function wilson(k,n,z=1.95996398454) {
  if (!n) return null
  const p=k/n, q=z*z/n
  const mid=(p+q/2)/(1+q), half=z*Math.sqrt((p*(1-p)+q/4)/n)/(1+q)
  return [k===0?0:mid-half,k===n?1:mid+half]
}

// Bound the two discordant probabilities separately at 97.5%, then subtract.
export function paired(wins,losses,n) {
  const a=wilson(wins,n,2.241402728), b=wilson(losses,n,2.241402728)
  return {wins,losses,delta:(wins-losses)/n,ci:[Math.max(-1,a[0]-b[1]),Math.min(1,a[1]-b[0])]}
}

export function analyze(runs) {
  const n=runs.length
  return Object.keys(arms).map(arm=>{
    const rows=runs.map(run=>run.results[arm])
    const sum=key=>rows.reduce((v,r)=>v+Number(r[key]),0)
    const wins=rows.filter((r,i)=>runs[i].results.full.onTime && !r.onTime).length
    const losses=rows.filter((r,i)=>!runs[i].results.full.onTime && r.onTime).length
    return {arm,n,onTime:sum('onTime')/n,ci:wilson(sum('onTime'),n),
      contrast:arm==='full'?null:paired(wins,losses,n),
      delivered:sum('delivered')/n,safe:sum('safe')/n,stop:sum('stops')/n,
      meanChecks:sum('checks')/n,falseActions:sum('falseActions'),repairs:sum('repairs')}
  })
}

export function run(options={},progress=()=>{}) {
  const config={...defaults,...options}
  const {seed,count,profile,deadline}=config
  if(!Number.isInteger(seed)||seed<0||seed>2147483647||
     !Number.isInteger(count)||count<1||count>10000||!Object.hasOwn(profiles,profile)||
     !Number.isInteger(deadline)||deadline<25||deadline>150) throw Error('Experiment parameters are out of range')
  const runs=[]
  for(let i=0;i<count;i++) {
    const scene=scenario(seed,i,profile)
    const results={}
    for(const arm of Object.keys(arms)) results[arm]=evaluate(scene,arm,deadline)
    runs.push({scene,results})
    if((i+1)%25===0 || i===count-1) progress(i+1)
  }
  return {version:'1.0.0',config,stats:analyze(runs),runs}
}

export function csv(report) {
  const {seed,profile,deadline}=report.config
  const fields=Object.keys(report.runs[0].results.full).filter(k=>k!=='events')
  const rows=[['version','seed','profile','deadline','map','mu','slip',...fields,'schedule','events'].join(',')]
  const quote=obj=>'"'+JSON.stringify(obj).replaceAll('"','""')+'"'
  for(const {scene,results} of report.runs) for(const r of Object.values(results)) {
    rows.push([report.version,seed,profile,deadline,scene.map,scene.physics.mu,scene.slip,
      ...fields.map(k=>r[k]),quote(scene.schedule),quote(r.events)].join(','))
  }
  return rows.join('\n')
}
