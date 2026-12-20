import {solveLeg} from './physics.js'
const rows=[]
for(const mu of [0.1,0.2,0.35,0.5,0.7])
  for(const mass of [12,16])
    for(const clearance of [1.5,1.56,Infinity])
      for(const speed of [1,1.5,2,2.5,3]) {
        const leg=solveLeg(mu,speed,clearance,mass)
        rows.push({mu,mass,clearance:Number.isFinite(clearance)?clearance:null,speed,
          impact:leg.peak>0,peak:leg.peak,seconds:leg.seconds,overshoot:Math.max(0,...leg.path)-1,docked:true})
      }
console.log(JSON.stringify(rows))
