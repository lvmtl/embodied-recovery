# Embodied Recovery

[中文说明](README.zh-CN.md) · [Experiment data](results/example.json) · [Tests](https://github.com/lvmtl/embodied-recovery/actions)

**How much does a delivery robot gain by remembering walls?** Compare two agents on the same grid, then plug in your own policy. Runs on a CPU with Python 3.10+ and the standard library.

## Watch a planner get stuck

Both agents pick up the package. On the way back, one keeps revisiting the same two cells. Here are five consecutive positions from seed 1 with movement noise disabled.

```text
Reactive    (6,4) → (6,3) → (6,4) → (6,3) → (6,4)    timeout at step 100
Memory      (6,4) → (6,3) → (6,2) → (5,2) → (4,2)    delivered at step 39
```

Both agents know their position and current goal. They see walls one cell away in four directions. Each step, the same breadth-first search treats unknown cells as open. The reactive agent forgets a wall as soon as it leaves view, so a blocked route looks promising again. The memory agent keeps every wall it sees during the episode.

## Reproduce this case

```bash
git clone https://github.com/lvmtl/embodied-recovery.git
cd embodied-recovery
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e .
embodied-recovery --seed 1 --episodes 1 --slip 0
```

On Windows PowerShell, use `py -m venv .venv` and `.venv\Scripts\Activate.ps1` for the two environment steps. The CLI prints summary metrics. Check `mean_steps` for 100 and 39. The position excerpts above come from the simulator.

## Test what drives the gap

```bash
embodied-recovery --output results/run.json
embodied-recovery --slip 0 --output results/no-slip.json
```

Each row uses seeds 0–99 on 9×9 maps with a 100-action budget. A slip leaves the agent in place. The outer border stays clear, so a route always exists.

| Slip probability | Reactive deliveries | Memory deliveries | Mean steps, reactive / memory |
|---|---:|---:|---:|
| 12% (default) | 13/100 | 100/100 | 91.00 / 38.62 |
| 0% | 13/100 | 100/100 | 90.55 / 34.26 |

The gap persists with perfect movement. This experiment measures obstacle memory in static grids. Both agents replan every step. Neither diagnoses failures explicitly. The results apply to this map generator and planner, with fixed start and goal locations.

Timeouts count as 100 steps here. `mean_successful_steps` averages only completed runs, so it covers different maps for each policy. The JSON contains `config`, `summary` and individual `episodes`. Pair runs by seed. Different paths can encounter different slips.

## Try a two-observation memory

Run this Python example after installation. It adds a policy for the current process and evaluates all three on the same maps.

```python
from embodied_recovery.agents import shortest_action
from embodied_recovery.benchmark import AGENTS, evaluate

class TwoViews:
    def __init__(self):
        self.previous = frozenset()

    def act(self, observation):
        walls = self.previous | observation.walls
        self.previous = observation.walls
        return shortest_action(observation, set(walls))

AGENTS["two_views"] = TwoViews
report = evaluate(episodes=100, seed=0, budget=100, size=9, slip=0.12)
for name, metrics in report["summary"].items():
    print(name, format(metrics["success_rate"], ".0%"))
```

Expected output is `reactive 13%`, `memory 100%` and `two_views 41%`. Try changing the memory window and rerunning on new seeds.

Each episode creates a fresh policy. Return `north`, `east`, `south`, `west` or `interact` to pick up or deliver at the goal. See [observations and actions](src/embodied_recovery/world.py), [policies](src/embodied_recovery/agents.py) and [metrics](src/embodied_recovery/benchmark.py).

Run `python -m unittest discover -s tests -v` to check your changes. [MIT license](LICENSE)
