import {create,advance,finished,toggle,policies,trial,delivery,pickup,limit} from './simulation.js'

const $ = id => document.getElementById(id)
const types = Object.keys(policies)
let frames=[], cursor=0, timer, batch=false, rows=[], config
const current = () => frames[cursor]
const options = types.map(type=>`<option value="${type}">${policies[type]}</option>`).join('')

function buildCard(index) {
  const card=document.createElement('article')
  card.className='panel card'
  const letter=index?'B':'A'
  card.innerHTML=`<div class="cardhead"><strong>${letter}</strong>
    <select aria-label="${letter} 策略">${options}</select><small></small></div>
    <div class="board"><canvas width="900" height="900"></canvas></div>
    <div class="stats"></div>`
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
const cards=[buildCard(0),buildCard(1)]

function draw(card,a,s) {
  card.querySelector('small').textContent=a.status
  const metrics=[['步数',a.steps],['已知墙',a.memory.length],['改道',a.replans],['打滑',a.slips]]
  card.querySelector('.stats').innerHTML=metrics.map(([name,n])=>
    `<span><strong>${n}</strong>${name}</span>`).join('')
  card.querySelectorAll('.tile').forEach((tile,i)=>{
    const kind=s.walls.includes(i)?(s.changes.includes(i)?'dynamic':'wall'):
      i===pickup?'parcel':i===delivery?'flag':''
    const known=$('memory').checked && a.memory.includes(i)
    tile.innerHTML=`<b class="${kind} ${known?'known':''}"></b>`+
      (a.pos===i?'<span class="bot"></span>':'')
    const title={dynamic:'新增障碍',wall:'障碍',parcel:'取件点',flag:'送达点','':'空地'}[kind]
    tile.setAttribute('aria-label',`第 ${1+Math.floor(i/9)} 行第 ${i%9+1} 列，${title}${a.pos===i?'，机器人':''}`)
  })
  const ctx=card.querySelector('canvas').getContext('2d')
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

function render() {
  const s=current()
  cards.forEach((card,i)=>draw(card,s.agents[i],s))
  $('seek').max=frames.length-1
  $('seek').value=cursor
  $('counter').textContent=cursor+' / '+limit
  $('step').disabled=finished(s)
  $('play').textContent=timer?'Ⅱ　暂停':finished(s)?'↻　重播':cursor?'▶　继续':'▶　开始'
  $('events').innerHTML=s.events.map(e=>
    `<div><time>${String(e.time).padStart(3,'0')}</time>${e.text}</div>`).join('')
}
function pause() {
  clearInterval(timer)
  timer=null
}
function reset() {
  pause()
  $('seed').value=Math.min(999999,Math.max(0,Math.floor(Number($('seed').value))))
  config={seed:+$('seed').value,interval:+$('interval').value,slip:+$('slip').value,
    capacity:+$('capacity').value,types:cards.map(card=>card.querySelector('select').value)}
  $('noise').value=config.slip+'%'
  $('cap').value=config.capacity+' 格'
  frames=[create(config)]
  cursor=0
  $('hint').textContent='点击任意地图增删障碍，两侧同步变化。拖动进度条可回放。'
  clearResults()
  render()
}
function edit(i) {
  pause()
  const s=current()
  if (finished(s)) $('hint').textContent='本轮已结束，回到之前的步骤或重置后再编辑。'
  else if (toggle(s,i)) {
    frames.length=cursor+1
    $('hint').textContent='地图已同步更新。机器人会在下一次决策时观察相邻格。'
  } else $('hint').textContent='请避开起点、任务点和机器人，并保留至少一条通路。'
  render()
}
function step() {
  if (cursor===frames.length-1 && !finished(current())) {
    const next=structuredClone(current())
    advance(next,config)
    frames.push(next)
  }
  cursor=Math.min(cursor+1,frames.length-1)
  if (finished(current())) pause()
  render()
}
function play() {
  if (finished(current())) cursor=0
  timer=setInterval(step,450/Number($('speed').value))
  render()
}
$('play').onclick=()=>{if (timer) {pause();render()} else play()}
$('step').onclick=()=>{pause();step()}
$('reset').onclick=reset
$('speed').onchange=()=>{if(timer){pause();play()}}
$('seek').oninput=()=>{pause();cursor=+$('seek').value;render()}
$('shuffle').onclick=()=>{$('seed').value=Math.floor(Math.random()*1000000);reset()}
for (const id of ['slip','capacity']) $(id).oninput=reset
for (const id of ['seed','interval','count']) $(id).onchange=reset
for (const id of ['plan','trail','memory']) $(id).onchange=render
$('help').onclick=()=>{pause();render();$('guide').showModal()}
$('close').onclick=()=>$('guide').close()

function switchMode(mode) {
  pause()
  batch=mode
  $('arena').hidden=$('layers').hidden=batch
  $('results').hidden=!batch
  $('batch').classList.toggle('active',batch)
  $('live').classList.toggle('active',!batch)
  $('title').textContent=batch?'批量评测':'动态避障实验'
  $('export').textContent=batch?'↓　导出结果 CSV':'↓　导出轨迹 JSON'
  $('export').disabled=batch && !rows.length
  render()
}
$('batch').onclick=()=>switchMode(true)
$('live').onclick=()=>switchMode(false)
let job=0
function clearResults() {
  job++
  rows=[]
  $('run').disabled=false
  $('chart').textContent='运行后显示各策略的送达率与平均动作次数。'
  $('export').disabled=batch
}
$('run').onclick=async()=>{
  clearResults()
  const token=job
  $('run').disabled=true
  const count=+$('count').value
  const data=[]
  for(let i=0;i<count;i++) {
    if (i%10===0) {
      $('chart').textContent=`正在评测 ${i} / ${count}`
      await new Promise(resolve=>setTimeout(resolve,0))
      if (token!==job) return
    }
    data.push(...trial({...config,seed:config.seed+i,types}))
  }
  rows=data
  $('run').disabled=false
  $('export').disabled=false
  let bars='',table=''
  for (const type of types) {
    const group=rows.filter(row=>row.type===type)
    const rate=group.filter(row=>row.done).length/count*100
    const mean=key=>(group.reduce((sum,row)=>sum+row[key],0)/count).toFixed(2)
    bars+=`<p>${policies[type]} · 送达率 <strong>${rate.toFixed(1)}%</strong></p>
      <meter aria-label="${policies[type]}送达率" value="${rate}" max="100"></meter>`
    table+=`<tr><td>${policies[type]}</td><td>${mean('steps')}</td><td>${mean('replans')}</td><td>${mean('slips')}</td></tr>`
  }
  $('chart').innerHTML=bars+`<table><thead><tr><th>策略</th><th>平均步数</th><th>平均改道</th><th>平均打滑</th></tr></thead>
    <tbody>${table}</tbody></table><p>种子 ${config.seed}–${config.seed+count-1} · 超时计 100 步，均值包含所有轮次。</p>`
}
$('export').onclick=()=>{
  const csv=['seed,type,done,steps,replans,slips,interval,slip_percent,capacity',
    ...rows.map(r=>[r.seed,r.type,r.done,r.steps,r.replans,r.slips,config.interval,config.slip,config.capacity].join(','))]
  const content=batch?csv.join('\n'):JSON.stringify({version:'0.4.0',config,frames})
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([content],{type:batch?'text/csv':'application/json'}))
  link.download='recovery-'+config.seed+(batch?'.csv':'.json')
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
reset()
