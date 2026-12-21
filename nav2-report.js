const status=document.getElementById('status')
try {
  const response=await fetch('continuous-v1.3.json')
  if(!response.ok) throw Error('Could not load experiment report')
  const data=await response.json()
  for(const [key,label] of Object.entries({fast:'Fast',conservative:'Conservative',rule:'Rule-based',learned:'Learned'})){
    const row=document.createElement('tr'), r=data.summary[key]
    for(const value of [label,r.success+'/'+r.n,r.impacts,r.mean_seconds.toFixed(3)]){
      const cell=document.createElement('td')
      cell.textContent=value
      row.append(cell)
    }
    document.getElementById('rows').append(row)
  }
  status.textContent='All results are recorded from continuous MuJoCo simulations.'
} catch(error){status.textContent=error.message}
