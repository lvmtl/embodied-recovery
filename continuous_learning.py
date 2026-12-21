"""Train a risk-aware speed selector on continuous MuJoCo braking recovery."""
import json
import random
from pathlib import Path
import numpy as np
from continuous_base import Base, DT

ACTIONS=(.15,.25,.40,.55)
ROOT=Path(__file__).resolve().parent

def scenario(rng):
    return (rng.uniform(.025,.65),rng.uniform(10,18),rng.uniform(.65,1.1))

def trial(case,speed):
    friction,mass,wall=case
    base=Base(friction,mass,[(wall,0,.04,2)])
    # Approach with a short, shared speed probe.
    for _ in range(45):
        base.step(.55,0)
    measured=float(base.data.qvel[0])
    gap=wall-.04-.19-float(base.data.qpos[0])
    key=(int(measured<.30),int(gap<.45))
    probe_impacts=base.total_impacts
    goal=wall-.28
    for step in range(1000):
        distance=goal-base.data.qpos[0]
        velocity=speed if distance>.10 else 0.
        if abs(distance)<.025 and abs(base.data.qvel[0])<.04:
            break
        if step>100 and abs(base.data.qvel[0])<.03:
            velocity=max(-.12,min(.12,2*distance))
        base.step(velocity,0)
        if abs(distance)<.025 and abs(base.data.qvel[0])<.04:
            break
        if base.total_impacts>probe_impacts:
            break
    return {"context":key,"impact":base.total_impacts>probe_impacts,
            "probe_impact":probe_impacts>0,"success":bool(abs(goal-base.data.qpos[0])<.025 and abs(base.data.qvel[0])<.04 and not base.contact),
            "seconds":(step+1)*DT}

def train(cases):
    history={}
    for case in cases:
        for action in ACTIONS:
            row=trial(case,action)
            history.setdefault(row["context"],{}).setdefault(action,[]).append(row)
    policy={}
    for key,actions in history.items():
        # Penalize failed docking and impact heavily, then minimize time.
        def score(action):
            return np.mean([r["seconds"]+12*r["impact"]+8*(not r["success"]) for r in actions[action]])
        policy[key]=min(actions,key=score)
    return policy

def run():
    train_cases=[scenario(random.Random(1300+i)) for i in range(60)]
    test_cases=[scenario(random.Random(2300+i)) for i in range(120)]
    policy=train(train_cases)
    results={name:[] for name in ("fast","conservative","rule","learned")}
    for case in test_cases:
        rows={action:trial(case,action) for action in ACTIONS}
        key=tuple(rows[ACTIONS[0]]["context"])
        for name,action in (("fast",.55),("conservative",.15),("rule",.15 if any(key) else .40),
                            ("learned",policy.get(key,.15))):
            results[name].append(rows[action])
    summary={name:{"n":len(rows),"impacts":sum(r["impact"] for r in rows),"success":sum(r["success"] for r in rows),
                   "probe_impacts":sum(r["probe_impact"] for r in rows),"mean_seconds":float(np.mean([r["seconds"] for r in rows]))}
             for name,rows in results.items()}
    return {"version":"1.3.0","training_cases":train_cases,"test_cases":test_cases,
            "policy":[{"context":list(key),"speed":action} for key,action in policy.items()],
            "summary":summary,"episodes":results}

if __name__=="__main__":
    print(json.dumps(run(),indent=2))
