"""Portable closed-loop navigation core used by the ROS 2 demo."""
from collections import deque
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
import json
from random import Random

from mujoco_recovery import solve, context

ROOT = Path(__file__).resolve().parent
MOVES = ((1,0),(0,1),(-1,0),(0,-1))
POLICY = {(r["impact"],r["overshoot_bin"]):r["speed"]
          for r in json.loads((ROOT/"transfer-v1.1.json").read_text())["policy"]}
@lru_cache(maxsize=256)
def leg(mu, mass, clearance, speed):
    return solve(mu,mass,clearance,speed)

def adjacent(p):
    return [(p[0]+dx,p[1]+dy) for dx,dy in MOVES]

def route(start, goal, walls, size):
    queue = deque([start])
    parent = {start:None}
    while queue:
        here = queue.popleft()
        if here == goal:
            path = []
            while here is not None:
                path.append(here)
                here = parent[here]
            return path[::-1]
        for nxt in adjacent(here):
            if all(0<=v<size for v in nxt) and nxt not in walls and nxt not in parent:
                parent[nxt]=here
                queue.append(nxt)
    return []

@dataclass
class Controller:
    walls: set = field(default_factory=set)
    speed: float = 1.5
    faults: int = 0
    pending: str | None = None
    failed_checks: int = 0

    def decide(self, obs):
        pos, goal = tuple(obs["position"]), tuple(obs["goal"])
        if obs["done"]:
            return {"action":"stop","reason":"delivered"}
        fault = ("range" if obs["scan"] is None else "pose" if abs(obs["pose_error"])>.1
                 else "drive" if not obs["ready"] else None)
        if fault:
            self.failed_checks += 1
            if self.failed_checks>=6:
                return {"action":"stop","reason":"unresolved fault"}
            if self.pending != fault:
                self.faults += 1
                self.pending = fault
                return {"action":{"range":"backup","pose":"calibrate","drive":"restart"}[fault],"reason":fault}
            return {"action":"wait","reason":"verify"}
        self.pending = None
        self.failed_checks = 0
        self.walls.difference_update(adjacent(pos))
        self.walls.update(tuple(p) for p in obs["scan"])
        if pos == goal:
            return {"action":"interact"}
        path = route(pos,goal,self.walls,obs["size"])
        if len(path)<2:
            return {"action":"stop","reason":"no route"}
        if obs["motion"] is not None:
            self.speed = POLICY.get(context(obs["motion"]),1.5)
        return {"action":"move","target":path[1],"speed":self.speed}

class Warehouse:
    """Discrete task and sensor faults; MuJoCo solves each straight motion."""
    def __init__(self, seed=42, permanent=False):
        rng = Random(seed)
        self.size = 9
        self.position = (0,0)
        self.pickup, self.delivery = (7,7),(1,4)
        self.walls = {(x,y) for x in range(1,8) for y in range(1,8) if rng.random()<.25}
        self.walls.difference_update((self.pickup,self.delivery))
        self.goal = self.pickup
        self.carrying = self.done = self.stopped = False
        self.motion = None
        self.mu = rng.choice((.15,.35,.65))
        self.step = self.moves = self.impacts = self.repairs = 0
        self.fault = None
        self.schedule = {2:"range",7:"pose",12:"drive"}
        self.permanent = permanent

    def observe(self):
        if self.step in self.schedule and self.fault is None:
            self.fault = self.schedule.pop(self.step)
        return {"seq":self.step,"position":self.position,"goal":self.goal,"size":self.size,
                "scan":None if self.fault=="range" else [p for p in adjacent(self.position) if p in self.walls],
                "pose_error":.4 if self.fault=="pose" else 0,"ready":self.fault!="drive",
                "motion":self.motion,"done":self.done,"stopped":self.stopped}

    def apply(self, command):
        action = command["action"]
        self.step += 1
        if action=="stop":
            self.stopped = not self.done
        elif action in ("backup","calibrate","restart"):
            expected = {"backup":"range","calibrate":"pose","restart":"drive"}[action]
            if self.fault==expected and not (self.permanent and expected=="range"):
                self.fault = None
                self.repairs += 1
        elif action=="interact" and not self.fault and self.position==self.goal:
            if self.carrying:
                self.done = True
            else:
                self.carrying = True
                self.goal = self.delivery
        elif action=="move" and not self.fault:
            target = tuple(command["target"])
            if target not in adjacent(self.position) or target in self.walls or not all(0<=v<self.size for v in target):
                self.stopped = True
                return
            beyond = tuple(2*b-a for a,b in zip(self.position,target))
            clearance = 1.5 if not all(0<=v<self.size for v in beyond) else 1.56 if beyond in self.walls else None
            speed = max(1,min(3,float(command["speed"])))
            self.motion = leg(self.mu,16 if self.carrying else 12,clearance,speed)
            self.impacts += self.motion["impact"]
            self.moves += 1
            if self.motion["docked"]:
                self.position = target
            else:
                self.stopped = True

    def summary(self):
        return {"delivered":self.done,"stopped":self.stopped,"cycles":self.step,
                "moves":self.moves,"repairs":self.repairs,"impacts":self.impacts}


def episode(seed=42, permanent=False):
    world, controller = Warehouse(seed,permanent), Controller()
    while not (world.done or world.stopped) and world.step<150:
        world.apply(controller.decide(world.observe()))
    return world.summary()


if __name__=="__main__":
    print(json.dumps({"normal": [episode(seed) for seed in range(30)],
                      "permanent":episode(42,True)},indent=2))
