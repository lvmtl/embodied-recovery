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
  $('caption').textContent=source+' · '+profiles[profile]+' · '+count+' 张地图 · 种子 '+seed+' · 预算 '+deadline
  $('metrics').innerHTML=[
    ['完整恢复 · 按时送达',pct(base.onTime)],
    ['完整恢复 · 停机',pct(base.stop)],
    ['相对仅等待 · 百分点',points(others.at(-1).contrast.delta)]
  ].map(([label,value])=>`<div>${label}<b>${value}</b></div>`).join('')
  $('plot').innerHTML=data.stats.map(r=>`<div class="bar">
    <div>${arms[r.arm]}</div><div class="track" title="${r.ci.map(pct).join(' – ')}">
    <i style="width:${pct(r.onTime)}"></i><em style="left:${pct(r.ci[0])};width:${pct(r.ci[1]-r.ci[0])}"></em></div>
    <b>${pct(r.onTime)}</b><span>${r.contrast?points(r.contrast.delta):'基准'}</span></div>`).join('')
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
  show(data,'预计算')
  $('status').textContent='已载入参考汇总。点击运行实验可按上方参数重算并导出逐轮数据。'
}
for(const button of buttons) button.onclick=()=>reference(button.dataset.ref)
fetch('reference-v1.json').then(r=>r.json()).then(data=>{
  refs=data
  if(!worker && !report){
    show(refs[0],'预计算')
    $('status').textContent='下方为 10,000 张地图的预计算结果。运行后显示本次结果。'
  }
}).catch(()=>{if(!worker) $('status').textContent='参考数据暂不可用，仍可运行实验。'})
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
  $('status').textContent='正在初始化仿真，完成前保留上次报告。'
  current.onerror=()=>finish('实验运行失败，请刷新后重试。')
  current.onmessage=({data})=>{
    if(current!==worker) return
    if(data.error) return finish(data.error)
    if(data.report) {
      show(data.report,'本次运行')
      finish('完成 '+config.count*7+' 次仿真。各组按地图一一配对。')
    } else {
      $('progress').value=data.completed
      $('status').textContent='已完成 '+data.completed+' / '+config.count+' 张地图'
    }
  }
  current.postMessage(config)
}
$('cancel').onclick=()=>finish('已停止，本次未完成的数据已丢弃。')
for(const ext of ['csv','json']) $(ext).onclick=()=>{
  const value=ext==='csv'?csv(report):JSON.stringify(report)
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([value],{type:ext==='csv'?'text/csv':'application/json'}))
  a.download='recovery-v1-'+report.config.profile+'-'+report.config.seed+'.'+ext
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
