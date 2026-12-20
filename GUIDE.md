# Experiment guide

[Project overview](README.md) · [Run the benchmark](https://lvmtl.github.io/embodied-recovery/benchmark.html) · [Open the lab](https://lvmtl.github.io/embodied-recovery/?compare=5)

Use the benchmark to isolate a recovery feature. Use the interactive lab to inspect individual decisions. The Python exercise at the end is an independent example of how obstacle memory affects routing.

## Benchmark protocol

Each map generates a fault schedule before any controller runs. Seven independent copies of the warehouse then run the same navigation task. The benchmark never invokes an LLM.

| Arm in the export | Intervention |
| --- | --- |
| `full` | Confirm a fault twice, apply one remedy and verify it |
| `instant` | Act on the first abnormal check |
| `range` | Disable the backup range sensor |
| `drift` | Disable pose recalibration |
| `motor` | Disable drive restart |
| `speed` | Keep adaptive planning but remove feedback speed adjustments |
| `wait` | Wait for spontaneous clearance, keeping speed feedback |

The primary outcome is **on-time delivery**. Every navigation step, health check and attempted repair costs one cycle. The 45-cycle default is a scoring threshold. Robots may still deliver late. An episode ends after delivery, a safe stop or 100 navigation steps.

### Reproduce v1.0

Select a profile, map count, seed and cycle budget in the browser. Reference reports contain summaries. Rerun to download episode CSV and JSON. With Node.js 22.18+ use the same arguments below. The optional last argument is a fresh output prefix. Omit it for summary-only output.

```sh
node --test simulation.test.mjs
node run-benchmark.mjs 10000 42 standard 45 standard-42
node run-benchmark.mjs 10000 42 stress 45 stress-42
node run-benchmark.mjs 10000 42 clean 45 clean-42
```

### [Reference results](reference-v1.json)

The same 10,000 maps starting at seed 42 were evaluated under three conditions and seven configurations, totaling 210,000 simulations. The primary endpoint is delivery within 45 cycles.

| Profile | Full | Immediate action | Wait only | Full minus wait, percentage points (approx. 95% interval) |
|---|---:|---:|---:|---:|
| Standard | 46.97% | 51.39% | 27.50% | +19.47 [18.37, 20.55] |
| Stress | 4.19% | 6.76% | 0.24% | +3.95 [3.46, 4.44] |
| Clean | 80.47% | 80.47% | 80.47% | 0 [−0.05, 0.05] |

Immediate action gained 4.42 points in standard conditions and caused 2,909 interventions on false alerts. Removing speed feedback left on-time delivery unchanged but reduced collision-free on-time delivery from 46.97% to 4.59%. Speed affects forces and drive seconds. The cycle score does not count seconds. Under stress the full controller still stopped on 71.96% of maps.

### Sampling and uncertainty

- Each map is a paired unit. Friction is sampled uniformly from 0.1, 0.2, 0.35, 0.5 and 0.7. Slip is sampled from 0%, 5%, 10%, 15% and 20%. Terrain changes every five steps, memory holds 24 cells and speed is capped at 3 m/s. Clean runs retain terrain changes and slips. Overlapping seed ranges reuse samples.
- Each consecutive five-step window contains one randomly timed injection. Standard uses 1–3 windows and stress uses 4. A one-check false drive alert accounts for 15% of injections. Permanent dual failures account for 3% and 10% respectively. Other events split equally between failed range, pose drift and drive dropout. Transients last 2–7 or 4–9 checks. Repair fails with probability 15% or 35%, respectively. Schedules are sampled before running controllers.
- Remove confirmation, backup ranging, recalibration, drive restart or speed feedback individually. A wait-only control disables all repair actions. Full recovery acts once after two abnormal checks. Six failed checks stop the episode. A failed action can still be followed by spontaneous clearance. Confirmation filters all one-check false alerts by construction.
- Each navigation step (including pickup, delivery, waiting and slipping), check and intervention costs one cycle. The deadline is a scoring threshold. Runs end on delivery, stop or 100 navigation steps. All maps remain in the denominator. Exports retain schedules, actual events, costs and impacts. Rates use 95% Wilson intervals. Paired contrasts subtract opposite endpoints of two 97.5% Wilson intervals for the two discordant proportions. This gives an approximate conservative interval per comparison with no adjustment across arms.
- [Simulation assumptions](benchmark.js) include fault durations, false alarms, repair probabilities and costs. Sampling intervals do not capture model error or hardware reliability.

### Read the exported data

A JSON report contains the configuration, aggregate statistics and a `runs` array. Each run pairs one `scene` with seven entries in `results`. The CSV contains one row per map and arm. Join on `index` within a run. The `schedule` field includes planned injections, while `events` includes only those reached before termination.

- `onTime` requires delivery within budget. `safe` also requires zero impact legs. Both rates use every map in the denominator.
- `falseActions` counts repairs attempted on one-check false alerts. `cleared` includes natural expiry even after a failed action.
- `cycles` counts discrete costs. `driveSeconds` measures simulated straight-line travel. These units answer different questions.
- `contrast.wins` counts maps where only the full controller met the deadline. `losses` counts the reverse. Divide their difference by the map count to obtain the paired rate difference.

## Interactive warehouse

The fault demo uses fixed timings and immediate repair. The randomized benchmark uses separate episodes and requires two checks in the full arm. Keep these results separate.

### [Run the five-policy fault experiment](https://lvmtl.github.io/embodied-recovery/?fault=1)

Press **Step** three times to see the first failed check. Continue stepping or press **Start**. The demo injects faults before moves 3, 8 and 13. Only E has automatic repair enabled in this preset. Enable it for everyone or disable it for everyone to run a controlled comparison. The standard lab starts with injection off.

| Injection | Observation | Intervention |
| --- | --- | --- |
| Range dropout | Missing scan, distinct from an empty scan | Switch to backup |
| Pose drift | 40 cm offset against a dock marker, threshold 10 cm | Recalibrate |
| Drive offline | Drive not ready | Reboot and cap the next actual leg at 1.25 m/s |
| Both range channels down | Missing scan after switchover | Stop safely on the sixth failed check |

The [preflight simulator](faults.js) corrupts device signals before motion. Diagnosis receives observations only. A new sample must verify the intervention. Transient faults last four checks. Active repair normally passes on check two, passive waiting on check five. Navigation, map changes, slip samples and LLM calls pause until all unfinished agents are ready. Later faults are skipped if the task ends early.

CSV separates incidents, active repairs, spontaneous clearance, stops, checks to readiness and diagnostic codes. JSON incidents contain first evidence, actions and retest samples. Checks are excluded from drive seconds. The 6 versus 15 checks in the demo follow from the modeled durations and retry rules. These counts cannot establish hardware reliability or rank navigation policies.

### [Compare five policies with physical feedback](https://lvmtl.github.io/embodied-recovery/?compare=5)

Press **Start** and compare C and E in the feedback panel. E uses C's adaptive planner and identical slip samples. A rule-based controller changes the next speed command from completed observations without reading hidden obstacles or the friction setting.

- Cut speed by 1 m/s after impact, 0.5 after slip or overshoot above 10 cm, or 0.25 for overshoot above 6.5 cm up to 10 cm.
- Raise speed by 0.25 m/s after three consecutive slip-free, impact-free legs below 3.5 cm overshoot. Commands stay between 1 m/s and the user limit. Each trial starts fresh.
- Speed does not change the route or random slip process. Travel time excludes turns and waiting. First impacts remain possible. JSON includes feedback observations and commands. CSV reports speed cuts and recoveries.
- Reproduce in classic mode with seeds 0–99, interval 5, slip 10%, capacity 24, μ = 0.35 and 3 m/s. C and E both delivered 99%. Mean impact legs were 8.06 and 0, with 34.50 and 35.21 seconds driving respectively. These figures apply only to this simulation setup.

### [Explore the four-policy view in 3D](https://lvmtl.github.io/embodied-recovery/?compare=4)

Press **Start**. Drag to orbit, use **Follow robot** to follow each vehicle, and **Overview** to reset the cameras. The four independent robots share a 9 × 9 m warehouse layout. Switch to **2D map** at any time without losing a frame. Click a floor tile or obstacle to edit the map in classic or live mode.

The [differential-drive model](robot.js) turns in place and advances in one-metre increments. It checks a swept circular footprint against boxes and samples four adjacent directions at sensor height. JSON frames include position, yaw and wheel angles in radians. The simulation assumes a level floor, ideal turns and discrete slip events. Turns and wheel angles are kinematic. Suspension and tire deformation are omitted.

### [Run the contact experiment](https://lvmtl.github.io/embodied-recovery/?impact=1)

The [physics layer](physics.js) uses [cannon-es 0.20.0](CANNON-LICENSE.txt) at 120 Hz. Each one-metre leg is rotated into a local lane with a ground plane, a rotation-locked spherical chassis (12 kg empty, 16 kg loaded) and the nearest box or boundary in braking range. Equivalent lanes reuse the same solution. The controller coasts after 0.72 m and actively corrects its stop. A stop within 6 mm is mapped back to the grid centre. Policies share settings and keep their original decision clock.

At 3 m/s, change μ from 0.15 to 0.80 and press **Step**. Compare the peak normal impact force and travel time. JSON stores sampled displacement and [absolute floor friction, bumper normal force] in N. CSV includes cumulative impulse in N·s, legs with contact, peak impact and straight-line seconds. Peaks depend on solver settings. These are simulated values, not hardware measurements. [Three.js r160](THREE-LICENSE.txt) renders the scene locally. Browsers without WebGL use the 2D view.

Compare two agents on the same map. Press **Start** to start or **Step** to advance one action. Click a cell to add or remove a wall. Drag the timeline to replay a decision. Editing an earlier frame replaces the subsequent trajectory. **Batch** compares reactive, static-memory, adaptive-memory and feedback policies on 50, 100 or 500 shared maps. Export a trace as JSON or batch results as CSV.

The adaptive policy removes disproven walls, limits memory by recency and relaxes stale constraints when stuck. The classical planners replan after each observation. A reroute counts a changed next move after a fresh observation. Batch runs exclude manual edits and include timeouts in mean steps. The browser uses its own seeded generator and shared per-tick slip draws. The Python results below use a separate static benchmark.

Run the web app locally with `python3 -m http.server 8000 --bind 127.0.0.1` from the repository root and open [localhost:8000](http://localhost:8000). Test the browser engine with Node.js 22+ using `node --test simulation.test.mjs`.

### Recorded and live model decisions

**Compare five policies** loads actual route choices recorded with DeepSeek R1 1.5B via Ollama. Press **Start** to replay, or **Batch → Run batch** to compare seeds 3–7. The five recorded runs used 31 model decisions. Replay checks every prompt against [the recording](decisions.json) and makes no inference requests. Regenerate it with `node record.mjs` and a local `deepseek-r1:1.5b` model. Outputs can vary by runtime.

**5 policies · Live LLM** accepts a full HTTPS Chat Completions URL, model ID and optional temporary key. Use only a trusted endpoint supporting browser CORS. Requests go directly to it. Keys stay in page memory and are excluded from exports. Start with one episode, up to 100 choices, with possible additional charges for retries. For local DeepSeek, serve this repository at `http://127.0.0.1:8000` with `python3 -m http.server 8000 --bind 127.0.0.1`, run Ollama with the model installed, and click **Local Ollama**. Browsers and local servers may block calls from public pages to localhost.

The fourth agent combines adaptive obstacle memory with a model that chooses between BFS routes at dispatch, goal changes and invalidations. The model receives coordinates, directions, estimated steps and revisit counts. Forced moves require no call. Invalid replies stop the run. Automated tests use recordings and mock responses. Classic mode compares four non-LLM policies.

## Python baseline

[Example output](results/example.json) · [Policy interface](src/embodied_recovery/agents.py)

**How much does a delivery robot gain by remembering walls?** Compare two agents on the same grid, then plug in your own policy. Runs on a CPU with Python 3.10+ and the standard library.

### Watch a planner get stuck

Both agents pick up the package. On the way back, one keeps revisiting the same two cells. Here are five consecutive positions from seed 1 with movement noise disabled.

```text
Reactive    (6,4) → (6,3) → (6,4) → (6,3) → (6,4)    timeout at step 100
Memory      (6,4) → (6,3) → (6,2) → (5,2) → (4,2)    delivered at step 39
```

Both agents know their position and current goal. They see walls one cell away in four directions. Each step, the same breadth-first search treats unknown cells as open. The reactive agent forgets a wall as soon as it leaves view, so a blocked route looks promising again. The memory agent keeps every wall it sees during the episode.

### Reproduce this case

```bash
git clone https://github.com/lvmtl/embodied-recovery.git
cd embodied-recovery
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e .
embodied-recovery --seed 1 --episodes 1 --slip 0
```

On Windows PowerShell, use `py -m venv .venv` and `.venv\Scripts\Activate.ps1` for the two environment steps. The CLI prints summary metrics. Check `mean_steps` for 100 and 39. The position excerpts above come from the simulator.

### Test what drives the gap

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

### Try a two-observation memory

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
