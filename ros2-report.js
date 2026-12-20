const get=async file=>{
  const response=await fetch(file)
  if(!response.ok) throw Error('Could not load '+file)
  return response.json()
}
try{
  const [nav,transfer]=await Promise.all([get('navigation-v1.2.json'),get('transfer-v1.2.json')])
  const sum=key=>nav.normal.reduce((total,episode)=>total+Number(episode[key]),0)
  document.getElementById('navigation').textContent=
    sum('delivered')+'/'+nav.normal.length+' deliveries · '+sum('repairs')+' repairs · '+sum('impacts')+' impact legs · Persistent fault: '+(nav.permanent.stopped?'safe stop':'failed')
  for(const [key,label] of Object.entries({fixed:'Fixed 3 m/s',conservative:'Fixed 1.5 m/s',rule:'Rule-based',learned:'Learned'})){
    const c=transfer.cannon[key],m=transfer.mujoco_results[key]
    const row=document.createElement('tr')
    for(const value of [label,c.collisions,m.collisions,m.docked+'/'+m.n,m.mean_cost.toFixed(4)]){
      const cell=document.createElement('td')
      cell.textContent=value
      row.append(cell)
    }
    document.getElementById('rows').append(row)
  }
}catch(error){document.getElementById('navigation').textContent=error.message}
