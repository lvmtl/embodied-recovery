// Health checks run between navigation ticks. Injectors corrupt measurements,
// while the diagnostic controller sees only the returned observations.
import {scan,center} from './robot.js'

export const scenarios={range:'测距断流',drift:'定位漂移',motor:'驱动掉线',dual:'双路测距失效'}
const remedies={range:'启用备用测距',drift:'按停靠标记校准',motor:'重启驱动并限速试行'}
const sequence=['range','drift','motor']
const budget=6

export function diagnose(sample) {
  if (!Array.isArray(sample.ranges)) return 'range'
  if (Math.abs(sample.offset)>0.1) return 'drift'
  if (!sample.ready) return 'motor'
  return null
}

function read(a,walls,incident) {
  const {kind,checks}=incident
  const active=checks<=4
  const primary=kind==='dual' || (active && kind==='range') ? null : scan(a.pose,walls)
  const spare=kind==='dual' ? null : scan(a.pose,walls)
  const bias=active && kind==='drift' ? 0.4 : 0
  return {
    ranges:incident.backup ? spare : primary,
    offset:a.pose.x+bias-center(a.pos).x-(incident.calibration || 0),
    ready:!(active && kind==='motor' && !incident.rebooted)
  }
}

function inspect(a,walls,incident,automatic) {
  incident.checks++
  const sample=read(a,walls,incident)
  incident.sample=sample
  const failure=diagnose(sample)
  if (!failure) {
    incident.result=incident.action?'restored':'cleared'
    if (incident.action==='motor') a.restartLimit=true
    a.status=incident.action?'复检通过':'自然恢复'
    return
  }
  incident.diagnosis=failure
  incident.evidence ??= sample
  if (incident.checks>=budget) {
    incident.result='stopped'
    a.status='复检失败 · 安全停机'
  } else if (automatic && !incident.action) {
    incident.action=failure
    if (failure==='range') incident.backup=true
    if (failure==='motor') incident.rebooted=true
    if (failure==='drift') incident.calibration=sample.offset
    a.status=remedies[failure]
  } else a.status=automatic?'复检仍异常':'停车等待'
}

export function checkpoint(s,config,log) {
  const fault=config.fault
  if (!fault || fault.kind==='off') return false
  const next=s.tick+1
  if (!s.checking) {
    if (s.checked===next) return false
    const index=(next-fault.start)/5
    const kind=fault.kind==='mixed' ? sequence[index] : index===0 ? fault.kind : null
    if (!kind) return false
    s.checking={kind,step:next,cycle:0}
    log('第 '+next+' 步前注入 · '+scenarios[kind])
    for (const a of s.agents) {
      a.motion=null
      if (a.done) continue
      a.incidents ??= []
      a.incidents.push({kind,step:next,checks:0,result:'pending'})
    }
  }
  s.checking.cycle++
  let waiting=false
  for (const [i,a] of s.agents.entries()) {
    if (a.done) continue
    const incident=a.incidents.at(-1)
    if (incident.result!=='pending') continue
    const automatic=fault.mode==='all' || (fault.mode==='feedback' && a.type==='feedback')
    inspect(a,s.walls,incident,automatic)
    log(String.fromCharCode(65+i)+' · '+scenarios[incident.diagnosis]+' · '+a.status)
    if (incident.result==='pending') waiting=true
    if (incident.result==='stopped') s.halted=true
  }
  if (!waiting) {
    s.checked=next
    s.checking=null
    log(s.halted?'重试耗尽，终止本轮':'全员就绪，下一帧继续导航')
  }
  return true
}

export function healthSummary(a) {
  const events=a.incidents || []
  const count=result=>events.filter(e=>e.result===result).length
  return {faults:events.length,restored:count('restored'),cleared:count('cleared'),
    stopped:count('stopped'),checks:events.reduce((n,e)=>n+e.checks,0),
    diagnoses:events.map(e=>e.diagnosis).join('|')}
}
