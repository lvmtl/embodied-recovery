import {scenarios,healthSummary} from './faults.js'
import {summary,create,advance,advanceWithModel,finished,toggle,policies,trial,delivery,pickup,limit} from './simulation.js'

const $ = id => document.getElementById(id)
import {requestChoice,promptFor} from './model.js'

const types = [...Object.keys(policies),'feedback']
const labels = {...policies,llm:'LLM 选路',feedback:'物理纠错'}
const withModel = () => $('mode').value!=='classic'
const replay = () => ['recorded','five'].includes($('mode').value)
const five = () => $('mode').value.startsWith('five')
const comparison = () => Object.keys(labels).slice(0,five()?5:4)
const settings = () => ({endpoint:$('endpoint').value.trim(),model:$('model').value.trim(),key:$('key').value.trim()})
let recording, pending, batchRequest
async function decision(query,seed,index,signal) {
  if (replay()) {
    if (!recording) {
      const response=await fetch('./decisions.json',{signal})
      if (!response.ok) throw Error('回放文件加载失败，请刷新后重试。')
      recording=await response.json()
    }
    const entry=recording.episodes[seed]?.[index]
    if (!entry || entry.prompt!==promptFor(query)) throw Error('回放与当前地图不匹配，请重置。')
    return entry.letter
  }
  const connection=settings()
  if (!connection.endpoint || !connection.model) throw Error('请先填写接口和模型名称。')
  return requestChoice(query,connection,signal)
}
function errorText(error) {
  if (error.name==='TimeoutError') return '模型请求超过 60 秒，请重试。'
  if (error instanceof TypeError || error instanceof SyntaxError) return '无法读取模型响应，请检查接口地址、网络与跨域设置。'
  return error.message
}
function modelStatus() {
  if (!withModel()) return ''
  const count=current().agents[3].decisions?.length || 0
  const text=replay()?'DeepSeek R1 1.5B · 真实决策回放 · 固定种子 3–7，切换实时模式可改图':'实时推理 · '+($('model').value || '请设置模型')
  return batch ? text : text+' · 已选路 '+count+' 次'
}
let frames=[], cursor=0, timer, batch=false, rows=[], config
const current = () => frames[cursor]
const options = types.map(type=>`<option value="${type}">${labels[type]}</option>`).join('')

const startCamera={yaw:0.36,tilt:0.94,zoom:1,follow:false}
const camera={...startCamera}
let factory,spatial=false
function adjust(change) {
  Object.assign(camera,change)
  $('follow').setAttribute('aria-pressed',String(camera.follow))
  for(const card of cards) card.scene?.camera()
}
function viewControls() {
  $('views').hidden=batch
  $('cameraBar').hidden=batch || !spatial
  $('space').setAttribute('aria-pressed',String(spatial))
  $('flat').setAttribute('aria-pressed',String(!spatial))
  $('maps').classList.toggle('spatial',spatial)
}
function showView(enabled) {
  spatial=enabled
  if (enabled) {
    try {
      for (const card of cards) {
        card.scene ??= factory(card.querySelector('.scene'),edit,adjust)
      }
      $('graphics').textContent=''
    } catch {
      spatial=false
      $('graphics').textContent='当前浏览器无法启动 WebGL，已切换至 2D 地图。'
    }
  }
  viewControls()
  render()
}
$('space').onclick=()=>showView(true)
let prefer3D=true
$('flat').onclick=()=>{prefer3D=false;showView(false)}
$('homeView').onclick=()=>adjust(startCamera)
$('follow').onclick=()=>adjust({follow:!camera.follow,zoom:1})
$('leftView').onclick=()=>adjust({yaw:camera.yaw-Math.PI/4})
$('rightView').onclick=()=>adjust({yaw:camera.yaw+Math.PI/4})
$('inView').onclick=()=>adjust({zoom:Math.min(2.5,camera.zoom*1.2)})
$('outView').onclick=()=>adjust({zoom:Math.max(0.65,camera.zoom/1.2)})

function buildCard(index) {
  const card=document.createElement('article')
  card.className='panel card'
  const letter='ABCDE'[index]
  card.innerHTML=`<div class="cardhead"><strong>${letter}</strong>
    <select aria-label="${letter} 策略">${options}</select><small></small></div>
    <canvas class="scene" aria-label="${letter} 三维仓库"></canvas>
    <div class="board"><canvas width="900" height="900"></canvas></div>
    <div class="stats"></div><div class="diagnosis" hidden></div>
    <section class="telemetry"><div class="reading"></div><canvas width="600" height="65" aria-label="当前行驶段摩擦力和碰撞力曲线"></canvas><div class="totals"></div></section>`
  card.querySelector('.scene').onwebglcontextlost=event=>{
    if (!card.isConnected || !spatial) return
    event.preventDefault()
    showView(false)
    $('graphics').textContent='三维绘图已中断，已切换至 2D，刷新可重新加载三维场景。'
  }
  card.querySelector('select').value=index?'adaptive':'reactive'
  card.querySelector('select').onchange=reset
  for(let i=0;i<81;i++) {
    const tile=document.createElement('button')
    tile.className='tile'
    tile.onclick=()=>edit(i)
    card.querySelector('.board').append(tile)
  }
  $('maps').append(card)
  return card
}
let cards=[buildCard(0),buildCard(1)]

function showForces(card,a) {
  const leg=a.motion
  card.querySelector('.reading').innerHTML=`<span>摩擦峰值 ${(leg?.friction||0).toFixed(1)} N</span>
    <span>撞击峰值 ${Math.round(leg?.peak||0)} N</span>`
  card.querySelector('.totals').textContent=`累计 ${a.driveTime.toFixed(2)} s · 碰撞 ${a.impacts} 段 · 峰值 ${Math.round(a.peakForce)} N`
  if (a.feedback) card.querySelector(".totals").textContent+=" · 限速 "+a.feedback.speed.toFixed(2)+" m/s · 降速 "+a.feedback.cuts+" 次"
  const ctx=card.querySelector('.telemetry canvas').getContext('2d')
  ctx.clearRect(0,0,600,65)
  if (!leg) return
  const top=Math.max(1,leg.friction,leg.peak)
  for (const [index,color] of ['#096c54','#cb4921'].entries()) {
    ctx.strokeStyle=color
    ctx.lineWidth=3
    ctx.beginPath()
    leg.forces.forEach((sample,i)=>ctx.lineTo(600*i/(leg.forces.length-1),61-57*sample[index]/top))
    ctx.stroke()
  }
}

function draw(card,a,s,duration) {
  showForces(card,a)
  const badge=card.querySelector('.diagnosis')
  const incident=a.incidents?.at(-1)
  badge.hidden=!incident
  if (incident) {
    const h=healthSummary(a)
    badge.dataset.state=incident.result
    badge.textContent=scenarios[incident.diagnosis]+' · '+({
      pending:a.status,restored:'已修复',cleared:'自然恢复',stopped:'安全停机'
    })[incident.result]+' · 累计自检 '+h.checks+' 次'
  }
  card.querySelector('small').textContent=a.status
  const metrics=[['步数',a.steps],['已知墙',a.memory.length],['改道',a.replans],['打滑',a.slips]]
  card.querySelector('.stats').innerHTML=metrics.map(([name,n])=>
    `<span><strong>${n}</strong>${name}</span>`).join('')
  if (spatial) {
    card.scene.update(a,s,{camera,color:getComputedStyle(card.querySelector('strong')).backgroundColor,
      plan:$('plan').checked,trail:$('trail').checked,memory:$('memory').checked},duration)
    return
  }
  card.querySelectorAll('.tile').forEach((tile,i)=>{
    const kind=s.walls.includes(i)?(s.changes.includes(i)?'dynamic':'wall'):
      i===pickup?'parcel':i===delivery?'flag':''
    const known=$('memory').checked && a.memory.includes(i)
    tile.innerHTML=`<b class="${kind} ${known?'known':''}"></b>`+
      (a.pos===i?'<span class="bot"></span>':'')
    const title={dynamic:'新增障碍',wall:'障碍',parcel:'取件点',flag:'送达点','':'空地'}[kind]
    tile.setAttribute('aria-label',`第 ${1+Math.floor(i/9)} 行第 ${i%9+1} 列，${title}${a.pos===i?'，机器人':''}`)
  })
  const ctx=card.querySelector('.board canvas').getContext('2d')
  ctx.clearRect(0,0,900,900)
  ctx.strokeStyle=getComputedStyle(card.querySelector('strong')).backgroundColor
  ctx.lineJoin=ctx.lineCap='round'
  function line(path,planned) {
    ctx.beginPath()
    ctx.globalAlpha=planned ? 0.75 : 0.35
    ctx.setLineDash(planned?[10,16]:[])
    ctx.lineWidth=planned?7:12
    path.forEach(i=>ctx.lineTo(i%9*100+50,Math.floor(i/9)*100+50))
    ctx.stroke()
  }
  if ($('trail').checked) line(a.visited,false)
  if ($('plan').checked) line(a.plan,true)
}

function render(animate=false) {
  const s=current()
  $('modelInfo').textContent=pending?'正在等待模型选择路线，可暂停取消…':modelStatus()
  const decisions=s.agents[3]?.decisions || []
  const latest=decisions.at(-1)
  if (latest) {
    const summary=latest.query.choices.map((c,i)=>`${'ABCD'[i]} ${c.direction} · ${c.steps} 步 · 重访 ${c.revisits} 格`)
    $('hint').textContent=`第 ${latest.step} 步选 ${latest.letter} ｜`+summary.join(' ｜ ')
  } else if (withModel()) $('hint').textContent='到达岔路需要选路时，候选路线会显示在这里。'
  if (five()) {
    const base=s.agents[2], a=s.agents[4], f=a.feedback
    const delta=a.driveTime-base.driveTime
    $('feedbackPanel').innerHTML=`<strong>E · 物理纠错</strong>
      <h2>${f.speed.toFixed(2)} m/s</h2>
      <p>当前限速 · ${f.reason}</p>
      <p>最近越位 ${f.overshoot==null?'—':(100*f.overshoot).toFixed(1)+' cm'}<br>
      降速 ${f.cuts} 次 · 提速 ${f.recoveries} 次</p>
      <hr><strong>与 C 自适应记忆对照</strong>
      <p>碰撞段数　${base.impacts} → ${a.impacts}<br>
      冲量 N·s　${base.totalImpulse.toFixed(1)} → ${a.totalImpulse.toFixed(1)}<br>
      行驶用时差　${delta>0?'+':''}${delta.toFixed(2)} s</p>
      <small>相同路线与打滑样本。撞击、越位或打滑后降速，连续三段稳定后逐级提速。</small>`
  }
  const duration=animate===true && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 320/Number($('speed').value) : 0
  if (!batch) cards.forEach((card,i)=>draw(card,s.agents[i],s,duration))
  $('seek').max=frames.length-1
  $('seek').value=cursor
  $('counter').textContent=s.tick+' / '+limit
  const health=$('health')
  health.hidden=config.fault.kind==='off'
  if (!health.hidden) {
    const active=s.agents.find(a=>a.incidents?.length)
    const last=active?.incidents.at(-1)
    health.dataset.state=s.halted?'stopped':s.checking?'pending':'ready'
    const title=s.halted?'安全停机 · 复检失败':s.checking?
      '导航暂停 · 第 '+s.checking.cycle+' 次自检':last?'复检通过 · 全员就绪':'待注入 · 第 '+config.fault.start+' 步前'
    const evidence=last?.evidence
    const reading=evidence ? (evidence.ranges===null?'无测距读数':!evidence.ready?'驱动未就绪':
      '定位偏差 '+Math.round(evidence.offset*100)+' cm') : ''
    const detail=last ? '第 '+last.step+' 步前 · '+scenarios[last.kind]+' ｜ '+reading+' → '+scenarios[last.diagnosis] :
      $('fault').selectedOptions[0].textContent
    health.textContent=title+'　'+detail+'　｜ '+$('repair').selectedOptions[0].textContent
  }
  $('step').disabled=finished(s) || !!pending
  $('play').textContent=(timer || pending)?'Ⅱ　暂停':finished(s)?'↻　重播':cursor?'▶　继续':'▶　开始'
  $('events').innerHTML=s.events.map(e=>
    `<div><time>${String(e.time).padStart(3,'0')}</time>${e.text}</div>`).join('')
}
function pause() {
  pending?.abort()
  pending=null
  clearInterval(timer)
  timer=null
}
let crashDemo=false
function reset(event) {
  if (event?.target && !['mu','velocity','reset'].includes(event.target.id)) crashDemo=false
  pause()
  if (replay()) {
    $('interval').value=5
    $('slip').value=10
    $('capacity').value=24
  }
  $('seed').value=Math.min(replay()?7:999999,Math.max(replay()?3:0,Math.floor(Number($('seed').value))))
  const physics={mu:+$('mu').value,speed:+$('velocity').value}
  $('muText').value=physics.mu.toFixed(2)
  $('velocityText').value=physics.speed.toFixed(2)+' m/s'
  const kind=$('fault').value
  const maxStart=kind==='mixed'?90:100
  $('faultStart').max=maxStart
  $('faultStart').value=Math.max(1,Math.min(maxStart,Math.floor(+$('faultStart').value)))
  $('faultStart').disabled=$('repair').disabled=kind==='off'
  const fault={kind,start:+$('faultStart').value,mode:$('repair').value}
  config={fault,physics,seed:+$('seed').value,interval:+$('interval').value,slip:+$('slip').value,
    capacity:+$('capacity').value,types:cards.map(card=>card.querySelector('select').value)}
  $('noise').value=config.slip+'%'
  $('cap').value=config.capacity+' 格'
  if (withModel()) {
    config.mode=$('mode').value
    config.model=replay()?'deepseek-r1:1.5b':settings().model
  }
  frames=[create(config)]
  if (crashDemo) toggle(frames[0],2)
  cursor=0
  $('hint').textContent='点击任意地图增删障碍，两侧同步变化。拖动进度条可回放。'
  clearResults()
  render()
}
function edit(i) {
  if (replay()) {
    $('hint').textContent='回放模式固定地图，切换实时 LLM 或经典算法后可以编辑。'
    return
  }
  pause()
  const s=current()
  if (finished(s)) $('hint').textContent='本轮已结束，回到之前的步骤或重置后再编辑。'
  else if (toggle(s,i)) {
    crashDemo=false
    frames.length=cursor+1
    $('hint').textContent='地图已同步更新。机器人会在下一次决策时观察相邻格。'
  } else $('hint').textContent='请避开起点、任务点和机器人，并保留至少一条通路。'
  render()
}
async function step() {
  if (pending) return
  if (cursor===frames.length-1 && !finished(current())) {
    const next=structuredClone(current())
    if (withModel()) {
      const controller=new AbortController()
      pending=controller
      try {
        await advanceWithModel(next,config,query=>{
          render()
          return decision(query,config.seed,next.agents[3].decisions.length,controller.signal)
        })
        if (controller.signal.aborted) return
        pending=null
      } catch(error) {
        if (controller.signal.aborted) return
        pause()
        render()
        $('modelInfo').textContent=errorText(error)
        return
      }
    } else advance(next,config)
    frames.push(next)
  }
  cursor=Math.min(cursor+1,frames.length-1)
  if (finished(current())) pause()
  render(true)
}
function play() {
  if (finished(current())) cursor=0
  timer=setInterval(step,450/Number($('speed').value))
  render()
}
$('play').onclick=()=>{if (timer || pending) {pause();render()} else play()}
$('step').onclick=()=>{pause();step()}
$('reset').onclick=reset
$('speed').onchange=()=>{if(timer){pause();play()}}
$('seek').oninput=()=>{pause();cursor=+$('seek').value;render()}
$('shuffle').onclick=()=>{crashDemo=false;$('seed').value=replay()?(config.seed===7?3:config.seed+1):Math.floor(Math.random()*1000000);reset()}
$('crash').onclick=()=>{
  switchMode(false)
  $('mode').value='classic'
  $('fault').value='off'
  $('mu').value=0.15
  $('velocity').value=3
  $('seed').value=3
  $('slip').value=0
  $('interval').value=0
  configure()
  edit(2)
  crashDemo=true
  step()
}
for (const id of ['mu','velocity','slip','capacity']) $(id).oninput=reset
for (const id of ['seed','interval','count','fault','faultStart','repair']) $(id).onchange=reset
for (const id of ['plan','trail','memory']) $(id).onchange=render
$('help').onclick=()=>{pause();render();$('guide').showModal()}
$('close').onclick=()=>$('guide').close()

function configure() {
  crashDemo=false
  const four=withModel()
  const controls=document.querySelector('.controls')
  if (four) $('arena').prepend(controls)
  else document.querySelector('.legend').after(controls)
  for(const card of cards) card.scene?.dispose()
  $('maps').replaceChildren()
  $('maps').classList.toggle('four',four)
  cards=(four?comparison().map((_,i)=>i):[0,1]).map(buildCard)
  if (five()) $('maps').insertAdjacentHTML('beforeend','<section class="panel" id="feedbackPanel"></section>')
  if (four) cards.forEach((card,i)=>{
    const select=card.querySelector('select')
    const type=Object.keys(labels)[i]
    select.replaceChildren(new Option(labels[type],type))
    select.disabled=true
  })
  $('demo').hidden=five() && replay()
  $('connection').hidden=!four || replay()
  for (const id of ['slip','interval','capacity']) $(id).disabled=replay()
  $('seed').min=replay()?3:0
  $('seed').max=replay()?7:999999
  if (replay()) $('seed').value=3
  const counts=replay()?[1,3,5]:four?[1,3,5,10]:[50,100,500]
  $('count').replaceChildren(...counts.map(n=>new Option(n,n)))
  $('count').value=replay()?5:four?1:100
  const requested=spatial
  spatial=false
  reset()
  if (requested) showView(true)
}
$('mode').onchange=configure
function faultDemo() {
  $('mode').value='five'
  $('fault').value='mixed'
  $('faultStart').value=3
  $('repair').value='feedback'
  configure()
  switchMode(false)
}
$('faultDemo').onclick=faultDemo
$('demo').onclick=()=>{$('mode').value='five';configure()}
$('local').onclick=()=>{
  $('endpoint').value='http://127.0.0.1:11434/api/generate'
  $('model').value='deepseek-r1:1.5b'
  $('key').value=''
  reset()
}
for (const id of ['endpoint','key','model']) $(id).oninput=reset
$('endpoint').oninput=()=>{$('key').value='';reset()}

function switchMode(mode) {
  if (batchRequest) clearResults()
  pause()
  batch=mode
  viewControls()
  $('arena').hidden=$('layers').hidden=batch
  $('results').hidden=!batch
  $('batch').classList.toggle('active',batch)
  $('live').classList.toggle('active',!batch)
  $('title').textContent=batch?'批量评测':'机器人仓库实验'
  $('export').textContent=batch?'↓　导出结果 CSV':'↓　导出轨迹 JSON'
  $('export').disabled=batch && !rows.length
  render()
}
$('batch').onclick=()=>switchMode(true)
$('live').onclick=()=>switchMode(false)
let job=0
function clearResults() {
  batchRequest?.abort()
  batchRequest=null
  $('stop').hidden=true
  job++
  rows=[]
  $('run').disabled=false
  $('chart').textContent='运行后显示各策略的送达率与平均动作次数。'
  $('export').disabled=batch
}
$('stop').onclick=clearResults
$('run').onclick=async()=>{
  clearResults()
  const token=job
  const controller=new AbortController()
  batchRequest=controller
  $('stop').hidden=false
  $('run').disabled=true
  const count=+$('count').value
  const data=[]
  const groupTypes=withModel()?comparison():types
  try {
    for(let i=0;i<count;i++) {
      $('chart').textContent=`正在评测 ${i+1} / ${count}`
      if (i%10===0) await new Promise(resolve=>setTimeout(resolve,0))
      if (token!==job) return
      const seed=replay()?3+(config.seed-3+i)%5:config.seed+i
      const episode={...config,seed,types:groupTypes}
      if (!withModel()) {
        data.push(...trial(episode))
        continue
      }
      const state=create(episode)
      while (!finished(state)) {
        await advanceWithModel(state,episode,query=>{
          $('chart').textContent=`第 ${i+1} / ${count} 轮 · 第 ${state.tick} 步 · 模型选路`
          return decision(query,seed,state.agents[3].decisions.length,controller.signal)
        })
        if (token!==job) return
      }
      for (const a of state.agents) {
        data.push(summary(a,seed))
      }
    }
  } catch(error) {
    if (token!==job) return
    clearResults()
    $('chart').textContent=errorText(error)
    return
  }
  batchRequest=null
  $('stop').hidden=true
  rows=data
  $('run').disabled=false
  $('export').disabled=false
  let bars='',table=''
  for (const type of groupTypes) {
    const group=rows.filter(row=>row.type===type)
    const rate=group.filter(row=>row.done).length/count*100
    const mean=key=>(group.reduce((sum,row)=>sum+row[key],0)/count).toFixed(2)
    bars+=`<p>${labels[type]} · 送达率 <strong>${rate.toFixed(1)}%</strong></p>
      <meter aria-label="${labels[type]}送达率" value="${rate}" max="100"></meter>`
    table+=`<tr><td>${labels[type]}</td><td>${mean('steps')}</td><td>${mean('replans')}</td><td>${mean('slips')}</td><td>${mean('driveTime')}</td><td>${mean('impacts')}</td><td>${mean('peakForce')}</td><td>${mean('totalImpulse')}</td><td>${mean('cuts')}</td><td>${mean('recoveries')}</td><td>${mean('faults')}</td><td>${mean('restored')}</td><td>${mean('cleared')}</td><td>${mean('stopped')}</td><td>${mean('checks')}</td></tr>`
  }
  $('chart').innerHTML=bars+`<table><thead><tr><th>策略</th><th>平均步数</th><th>平均改道</th><th>平均打滑</th><th>行驶 s</th><th>碰撞段</th><th>峰值 N</th><th>冲量 N·s</th><th>降速</th><th>提速</th><th>故障</th><th>修复</th><th>自然恢复</th><th>停机</th><th>自检次数</th></tr></thead>
    <tbody>${table}</tbody></table><p>种子 ${replay()?[...new Set(rows.map(r=>r.seed))].join('、'):config.seed+'–'+(config.seed+count-1)} · 超时计 100 步，各列为全部轮次均值。自检次数仅统计各车就绪前的检查，独立于步数和行驶秒数。</p>`
}
$('export').onclick=()=>{
  const csv=['seed,type,done,steps,replans,slips,interval,slip_percent,capacity,mode,model,decisions,mu,speed_mps,drive_seconds,impact_legs,peak_N,impulse_Ns,speed_cuts,speed_recoveries,fault_kind,fault_start,repair_mode,faults,restored,cleared,stopped,checks,diagnoses',
    ...rows.map(r=>[r.seed,r.type,r.done,r.steps,r.replans,r.slips,config.interval,config.slip,config.capacity,
      config.mode || 'classic',(config.model || '').replace(/[^a-zA-Z0-9_.:/-]/g,'_').replace(/^-/,'_'),r.calls || 0,config.physics.mu,config.physics.speed,r.driveTime,r.impacts,r.peakForce,r.totalImpulse,r.cuts,r.recoveries,config.fault.kind,config.fault.start,config.fault.mode,r.faults,r.restored,r.cleared,r.stopped,r.checks,r.diagnoses].join(','))]
  const content=batch?csv.join('\n'):JSON.stringify({version:'0.9.0',config,frames})
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([content],{type:batch?'text/csv':'application/json'}))
  link.download='recovery-'+config.seed+(batch?'.csv':'.json')
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
if (new URLSearchParams(location.search).has('fault')) {
  faultDemo()
} else if (new URLSearchParams(location.search).has('impact')) {
  reset()
  $('crash').click()
} else if (new URLSearchParams(location.search).get('compare')==='5') {
  $('mode').value='five'
  configure()
} else if (new URLSearchParams(location.search).get('compare')==='4') {
  $('mode').value='recorded'
  configure()
} else reset()
viewControls()
$('space').disabled=true
try {
  factory=(await import('./warehouse.js')).warehouse
  $('space').disabled=false
  showView(prefer3D)
} catch {
  $('graphics').textContent='三维模块加载失败，当前可使用 2D 地图。'
  showView(false)
}
