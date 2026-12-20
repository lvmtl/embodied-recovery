"""Paired, cross-engine recovery experiment for one-metre braking manoeuvres."""
import argparse
import json
import math
import random
import subprocess
from pathlib import Path

import mujoco
import numpy as np

SPEEDS = (1, 1.5, 2, 2.5, 3)
ROOT = Path(__file__).resolve().parent


def solve(mu, mass, clearance, speed):
    wall = "" if clearance is None else (
        f'<geom name="wall" type="box" pos="{clearance+0.44} 0 0.6" '
        'size="0.44 0.44 0.6" friction="0 0 0"/>'
    )
    xml = f'''<mujoco model="braking lane">
    <option timestep="0.008333333333333333" gravity="0 0 -9.81"/>
    <worldbody>
      <geom name="floor" type="plane" size="0 0 0.1" friction="{mu} 0 0"/>
      {wall}
      <body name="cart" pos="0 0 0.41">
        <joint name="travel" type="slide" axis="1 0 0"/>
        <joint name="vertical" type="slide" axis="0 0 1"/>
        <geom name="cart" type="sphere" size="0.41" mass="{mass}" friction="{mu} 0 0"/>
      </body>
    </worldbody></mujoco>'''
    model = mujoco.MjModel.from_xml_string(xml)
    data = mujoco.MjData(model)
    wall_id = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_GEOM, "wall")
    braking = correcting = False
    peak = overshoot = 0.0
    force = np.zeros(6)
    for step in range(600):
        x, v = float(data.qpos[0]), float(data.qvel[0])
        braking |= x >= 0.72
        correcting |= braking and (v < 0.06 or x >= 1)
        target = max(-0.85, min(0.85, 9*(1-x))) if correcting else speed
        effort = mass*(target-v)/model.opt.timestep + mass*mu*9.81*np.sign(target)
        data.qfrc_applied[0] = 0 if braking and not correcting else np.clip(effort, -200, 200)
        mujoco.mj_step(model, data)
        overshoot = max(overshoot, float(data.qpos[0])-1)
        for i in range(data.ncon):
            contact = data.contact[i]
            if wall_id >= 0 and wall_id in (contact.geom1, contact.geom2):
                mujoco.mj_contactForce(model, data, i, force)
                peak = max(peak, float(force[0]))
        if correcting and abs(data.qpos[0]-1)<0.006 and abs(data.qvel[0])<0.06:
            break
    return dict(mu=mu,mass=mass,clearance=clearance,speed=speed,impact=peak>0,
                peak=peak,seconds=(step+1)*model.opt.timestep,
                overshoot=overshoot,docked=bool(abs(data.qpos[0]-1)<0.006 and abs(data.qvel[0])<0.06))


def context(probe):
    # Observable outcome of a previous high-speed command, not true friction.
    return (probe["impact"], int(min(4, max(0, probe["overshoot"])/0.05)))


def cost(row):
    return row["seconds"] + 4*row["impact"] + 10*(not row["docked"])


def index(rows):
    return {(r["mu"],r["mass"],r["clearance"],r["speed"]):r for r in rows}


def train(rows, train_cases, seed=31, episodes=6000):
    rng = random.Random(seed)
    values = {}
    for _ in range(episodes):
        case = rng.choice(train_cases)
        key = context(rows[(*case,3)])
        counts, means = values.setdefault(key, ([0]*5,[0.0]*5))
        action = rng.randrange(5) if rng.random()<0.25 or 0 in counts else min(range(5),key=lambda i:means[i])
        counts[action] += 1
        observation = cost(rows[(*case,SPEEDS[action])])
        means[action] += (observation-means[action])/counts[action]
    return {key:SPEEDS[min(range(5),key=lambda i:means[i] if counts[i] else math.inf)]
            for key,(counts,means) in values.items()}


def assess(rows, cases, policy):
    results = {"fixed":[], "conservative":[], "rule":[], "learned":[]}
    for case in cases:
        probe = rows[(*case,3)]
        rule = 2 if probe["impact"] else 2.5 if probe["overshoot"]>0.065 else 3
        for name,speed in zip(results,(3,1.5,rule,policy.get(context(probe),1.5))):
            results[name].append(rows[(*case,speed)])
    return {name:dict(n=len(samples), collisions=sum(r["impact"] for r in samples),
                      docked=sum(r["docked"] for r in samples),
                      mean_seconds=float(np.mean([r["seconds"] for r in samples])),
                      mean_cost=float(np.mean([cost(r) for r in samples])))
            for name,samples in results.items()}


def run():
    cannon = index(json.loads(subprocess.check_output(["node",str(ROOT/"recovery-data.mjs")])))
    cases = sorted({key[:3] for key in cannon},key=str)
    random.Random(19).shuffle(cases)
    train_cases,test_cases=cases[:20],cases[20:]
    learned=train(cannon,train_cases)
    mj=index([solve(*case,speed) for case in test_cases for speed in SPEEDS])
    return dict(version="1.1.0",mujoco=mujoco.__version__,train_cases=train_cases,test_cases=test_cases,
                training_episodes=6000,training_seed=31,split_seed=19,
                policy=[dict(impact=k[0],overshoot_bin=k[1],speed=v) for k,v in learned.items()],
                cannon=assess(cannon,test_cases,learned),mujoco_results=assess(mj,test_cases,learned),
                mujoco_legs=list(mj.values()))


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    report=json.dumps(run(),indent=2)
    if args.output:
        args.output.write_text(report+"\n")
    else:
        print(report)
