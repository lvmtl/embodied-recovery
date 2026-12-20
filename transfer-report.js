const labels={fixed:'Fixed 3 m/s',conservative:'Fixed 1.5 m/s',rule:'Rule-based',learned:'Learned'}
const status=document.getElementById('status')
try {
  const response=await fetch('transfer-v1.1.json')
  if(!response.ok) throw new Error('Report unavailable')
  const report=await response.json()
  for(const [key,label] of Object.entries(labels)){
    const a=report.cannon[key], b=report.mujoco_results[key]
    const row=document.createElement('tr')
    for(const value of [label,a.collisions,b.collisions,b.docked+'/'+b.n,b.mean_seconds.toFixed(3)]){
      const cell=document.createElement('td')
      cell.textContent=value
      row.append(cell)
    }
    document.getElementById('rows').append(row)
  }
  status.textContent='MuJoCo '+report.mujoco+' · '+report.training_episodes+' training samples · '+report.test_cases.length+' held-out cases'
}catch(error){status.textContent=error.message}
