"""Evaluate the frozen v1.1 policy on new randomized matched engine cases."""
import json
import random
import subprocess
from pathlib import Path
from mujoco_recovery import SPEEDS, assess, index, solve

ROOT = Path(__file__).resolve().parent


def run(count=120, seed=1202):
    rng = random.Random(seed)
    # Continuous friction, mass and clearance values exclude the v1.1 grid.
    cases = [(round(rng.uniform(.08,.85),4), round(rng.uniform(10,19),3),
              None if i%4 == 0 else round(rng.uniform(1.46,1.7),4))
             for i in range(count)]
    report = json.loads((ROOT/"transfer-v1.1.json").read_text())
    policy = {(r["impact"],r["overshoot_bin"]):r["speed"] for r in report["policy"]}
    cannon = index(json.loads(subprocess.check_output(
        ["node",str(ROOT/"expanded-data.mjs")],input=json.dumps(cases),text=True)))
    mj = index([solve(*case, speed) for case in cases for speed in SPEEDS])
    return {"version":"1.2.0","seed":seed,"cases":cases,"mujoco":report["mujoco"],
            "cannon":assess(cannon,cases,policy),"mujoco_results":assess(mj,cases,policy),
            "mujoco_legs":list(mj.values()),"cannon_legs":list(cannon.values())}


if __name__=="__main__":
    print(json.dumps(run(),indent=2))
