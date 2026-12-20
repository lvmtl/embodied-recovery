import {profiles,arms,csv} from './benchmark.js'
const $=id=>document.getElementById(id)
const pct=x=>(x*100).toFixed(2)+'%'
const points=x=>(x>0?'+':'')+(x*100).toFixed(2)
let report,worker,refs
function show(data,source) {
  report=data
  const {profile,count,deadline,seed}=data.config
  const [base,...others]=data.stats
  $('results').hidden=false
  $('csv').disabled=!data.runs
  $('caption').textContent=source+' · '+profiles[profile]+' · '+count+' maps · Seed '+seed+' · Budget '+deadline
  $('metrics').innerHTML=[
    ['Full recovery · On time',pct(base.onTime)],
    ['Full recovery · Stopped',pct(base.stop)],
    ['Gain vs waiting (pp)',points(others.at(-1).contrast.delta)]
  ].map(([label,value])=>`<div>${label}<b>${value}</b></div>`).join('')
  $('plot').innerHTML=data.stats.map(r=>`<div class="bar">
    <div>${arms[r.arm]}</div><div class="track" title="${r.ci.map(pct).join(' – ')}">
    <i style="width:${pct(r.onTime)}"></i><em style="left:${pct(r.ci[0])};width:${pct(r.ci[1]-r.ci[0])}"></em></div>
    <b>${pct(r.onTime)}</b><span>${r.contrast?points(r.contrast.delta):'Baseline'}</span></div>`).join('')
  $('rows').innerHTML=data.stats.map(r=>{
    const c=r.contrast
    return '<tr>'+[arms[r.arm],c?c.wins+' / '+c.losses:'—',c?c.ci.map(points).join(' ~ '):'—',
      pct(r.delivered),pct(r.safe),pct(r.stop),r.meanChecks.toFixed(2),r.falseActions]
      .map(v=>'<td>'+v+'</td>').join('')+'</tr>'
  }).join('')
}
const buttons=document.querySelectorAll('[data-ref]')
function busy(active) {
  $('go').hidden=active
  $('cancel').hidden=$('progress').hidden=!active
  for(const el of document.querySelectorAll('input,select,[data-ref]')) el.disabled=active
  if(!active){worker?.terminate();worker=null}
}
function finish(text) {
  busy(false)
  $('status').textContent=text
}
function reference(profile) {
  if(!refs) return
  const data=refs.find(r=>r.config.profile===profile)
  for(const [key,value] of Object.entries(data.config)) $('settings').elements[key].value=value
  show(data,'Reference')
  $('status').textContent='Reference loaded. Run the experiment to reproduce it and export episodes.'
}
for(const button of buttons) button.onclick=()=>reference(button.dataset.ref)
fetch('reference-v1.json').then(r=>r.json()).then(data=>{
  refs=data
  if(!worker && !report){
    show(refs[0],'Reference')
    $('status').textContent='Showing reference results for 10,000 maps. Run the experiment to replace them with your results.'
  }
}).catch(()=>{if(!worker) $('status').textContent='Reference data is unavailable. You can still run the experiment.'})
$('settings').onsubmit=event=>{
  event.preventDefault()
  if(worker) return
  const config=Object.fromEntries(new FormData(event.target))
  for(const key of ['seed','count','deadline']) config[key]=Number(config[key])
  const current=new Worker('bench-worker.js',{type:'module'})
  worker=current
  busy(true)
  $('progress').max=config.count
  $('progress').value=0
  $('status').textContent='Starting simulation. The previous report stays visible until completion.'
  current.onerror=()=>finish('Experiment failed. Refresh and try again.')
  current.onmessage=({data})=>{
    if(current!==worker) return
    if(data.error) return finish(data.error)
    if(data.report) {
      show(data.report,'Your run')
      finish('Completed '+config.count*7+' simulations paired by map.')
    } else {
      $('progress').value=data.completed
      $('status').textContent='Completed '+data.completed+' / '+config.count+' maps'
    }
  }
  current.postMessage(config)
}
$('cancel').onclick=()=>finish('Stopped. Incomplete results discarded.')
for(const ext of ['csv','json']) $(ext).onclick=()=>{
  const value=ext==='csv'?csv(report):JSON.stringify(report)
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([value],{type:ext==='csv'?'text/csv':'application/json'}))
  a.download='recovery-v1-'+report.config.profile+'-'+report.config.seed+'.'+ext
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
