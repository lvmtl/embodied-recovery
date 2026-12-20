import {readFileSync} from 'node:fs'
import {solveLeg} from './physics.js'
const cases=JSON.parse(readFileSync(0,'utf8')), rows=[]
for(const [mu,mass,clearance] of cases)
  for(const speed of [1,1.5,2,2.5,3]){
    try{
      const leg=solveLeg(mu,speed,clearance??Infinity,mass)
      rows.push({mu,mass,clearance,speed,impact:leg.peak>0,peak:leg.peak,seconds:leg.seconds,overshoot:Math.max(0,...leg.path)-1,docked:true})
    }catch(error){
      if(error.message!=='The robot could not dock within five seconds.') throw error
      // This solver does not return telemetry for unsuccessful docking.
      // Count the timeout as a failure and conservatively score unknown impact.
      rows.push({mu,mass,clearance,speed,impact:true,peak:null,seconds:5,overshoot:0,docked:false})
    }
  }
console.log(JSON.stringify(rows))
