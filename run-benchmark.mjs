import {writeFileSync} from 'node:fs'
import {run,csv} from './benchmark.js'
const [count='1000',seed='42',profile='standard',deadline='45',prefix]=process.argv.slice(2)
const report=run({count:Number(count),seed:Number(seed),profile,deadline:Number(deadline)})
const {runs,...result}=report
if(prefix) {
  writeFileSync(prefix+'.csv',csv(report),{flag:'wx'})
  writeFileSync(prefix+'.json',JSON.stringify(report),{flag:'wx'})
}
console.log(JSON.stringify(result,null,2))
