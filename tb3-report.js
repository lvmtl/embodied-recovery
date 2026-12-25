const status = document.getElementById('status')
try {
  const response = await fetch('tb3-results.json')
  if (!response.ok) throw Error('Report unavailable')
  const trials = await response.json()
  for (const trial of trials) {
    const row = document.createElement('tr')
    const latency = trial.recovery_s ?? trial.stop_s
    const values = [
      trial.scenario === 'transient' ? 'Transient' : 'Persistent',
      trial.states.at(-1), latency.toFixed(2), trial.distance_m.toFixed(3),
      trial.scans, trial.odometry, trial.verified ? 'Pass' : 'Fail'
    ]
    for (const value of values) {
      const cell = document.createElement('td')
      cell.textContent = value
      row.append(cell)
    }
    document.getElementById('rows').append(row)
  }
  const stop = trials.find(t => t.scenario === 'permanent')
  status.textContent = 'After the fault gate reopened, the adapter commanded ' +
    stop.last_output_mps + ' m/s. Peak speed was ' + stop.post_release_peak_mps.toExponential(2) +
    ' m/s and odometry drift was ' + stop.post_release_drift_m.toExponential(2) + ' m.'
} catch (error) {
  status.textContent = error.message
}
