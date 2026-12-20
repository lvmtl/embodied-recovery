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
  const active=checks<=(incident.duration ?? 4)
  const primary=kind==='dual' || (active && kind==='range') ? null : scan(a.pose,walls)
  const spare=kind==='dual' ? null : scan(a.pose,walls)
  const bias=active && kind==='drift' ? (incident.bias ?? 0.4) : 0
  return {
    ranges:incident.backup ? spare : primary,
    offset:a.pose.x+bias-center(a.pos).x-(active ? incident.calibration || 0 : 0),
    ready:!(active && kind==='motor' && !incident.rebooted)
  }
}

function inspect(a,walls,incident,automatic,fault) {
  incident.checks++
  const sample=read(a,walls,incident)
  incident.sample=sample
  const failure=diagnose(sample)
  if (!failure) {
    // Do not attribute natural expiry to an attempted action.
    const repaired=incident.action && !incident.failed && incident.checks<=(incident.duration ?? 4)
    incident.result=repaired?'restored':'cleared'
    if (incident.action==='motor') a.restartLimit=true
    a.status=repaired?'复检通过':'自然恢复'
    return
  }
  incident.diagnosis=failure
  incident.evidence ??= sample
  if (incident.checks>=budget) {
    incident.result='stopped'
    a.status='复检失败 · 安全停机'
  } else if (automatic && !incident.action && failure!==fault.disabled &&
             incident.checks>=(fault.confirm ?? 1)) {
    incident.action=failure
    if (incident.failed) {
      a.status='已尝试修复，等待复检'
      return
    }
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
    const event=fault.schedule?.find(e=>e.step===next)
    const kind=fault.schedule ? event?.kind : fault.kind==='mixed' ? sequence[index] : index===0 ? fault.kind : null
    if (!kind) return false
    s.checking={kind,step:next,cycle:0}
    log('第 '+next+' 步前注入 · '+scenarios[kind])
    for (const a of s.agents) {
      a.motion=null
      if (a.done) continue
      a.incidents ??= []
      a.incidents.push({...event,kind,step:next,checks:0,result:'pending'})
    }
  }
  s.checking.cycle++
  let waiting=false
  for (const [i,a] of s.agents.entries()) {
    if (a.done) continue
    const incident=a.incidents.at(-1)
    if (incident.result!=='pending') continue
    const automatic=fault.mode==='all' || (fault.mode==='feedback' && a.type==='feedback')
    inspect(a,s.walls,incident,automatic,fault)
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
