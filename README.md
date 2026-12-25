# Embodied Recovery

**Inject a fault in a 3D warehouse and watch five robot policies respond.** When a warehouse robot loses its range sensor, should it switch to a backup, check again or wait? Embodied Recovery measures how those choices affect delivery, collisions and unnecessary repairs.

[**Try the fault demo**](https://lvmtl.github.io/embodied-recovery/?fault=1) · [**Run the benchmark**](https://lvmtl.github.io/embodied-recovery/benchmark.html) · [Compare five policies](https://lvmtl.github.io/embodied-recovery/?compare=5) · [Experiment guide](GUIDE.md)

## Try a sensor failure in four clicks

Open the [fault demo](https://lvmtl.github.io/embodied-recovery/?fault=1) and press **Step** three times. Before the third move, the range sensor stops reporting. Robot E switches to its backup. Press **Step** once more to see the new reading verified. The other robots wait for the original signal to return.

The demo enables automatic recovery only for E. Change **Automatic recovery** to **All robots** to give every policy the same recovery tools. No installation, GPU or API key is required for the default demos.

[![Robot E in the 3D warehouse after switching to backup ranging and passing a second check](recovery-demo.png)](https://lvmtl.github.io/embodied-recovery/?fault=1)

## TurtleBot3 in Gazebo · v1.4

The same ROS 2 recovery adapter now runs with the official TurtleBot3 Burger model. In a transient command outage the robot resumed motion after 1.387 s. A persistent outage triggered a latched stop after 2.222 s. The robot stayed still when the test restored the command channel.

[View the experiment](https://lvmtl.github.io/embodied-recovery/TB3.html) · [Reproduce both trials](TB3.md) · [Measurements](tb3-results.json)

## Test recovery on your own ROS 2 simulator

The same adapter handled temporary drive stalls and stopped on persistent stalls in two simulated bases. Connect a planner, odometry and laser scan using topic remapping. The adapter runs independently of the physics engine.

[Integration guide](PORTABILITY.md) · [Six measured runs](portability-results.json) · [ROS 2 adapter](recovery_adapter.py)

## What the robot learns

In 120 held-out MuJoCo braking trials, the learned controller and the rule-based controller each docked successfully 117 times with zero impacts. Mean attempt time fell from **2.12 to 1.67 seconds**. The conservative controller docked in all 120 trials in 4.07 seconds on average. These are simulated braking results.

[Explore the results](https://lvmtl.github.io/embodied-recovery/NAV2.html) · [Training and ROS 2 setup](NAV2.md) · [SLAM and Nav2 test status](https://github.com/lvmtl/embodied-recovery/actions/workflows/nav2.yml) · [Earlier studies](VERSIONS.md)

## What can you measure?

| Question | Experiment | What to watch |
| --- | --- | --- |
| Which repair helps most? | [Recovery benchmark](https://lvmtl.github.io/embodied-recovery/benchmark.html) | Seven configurations face identical fault schedules on each map. Disable one feature at a time. |
| Does memory change the route? | [Five-policy lab](https://lvmtl.github.io/embodied-recovery/?compare=5) | Compare reactive, static memory, adaptive memory, LLM routing and speed feedback. |
| Can a robot avoid an impact? | [Contact demo](https://lvmtl.github.io/embodied-recovery/?impact=1) | Raise floor friction, press **Step** and compare peak force and travel time. |

The benchmark fixes the navigation planner so differences can be attributed to the recovery settings. The five-policy lab tests navigation separately. Its default LLM uses [recorded DeepSeek decisions](decisions.json) on five maps. [Live inference](GUIDE.md#recorded-and-live-model-decisions) is optional.

## What the reference runs show

Across 10,000 matched maps under standard faults, full recovery delivered on time **19.47 percentage points** more often than waiting alone. The approximate 95% paired interval was **18.37 to 20.55 points**.

| Fault profile | Full recovery | Act immediately | Wait only |
| --- | ---: | ---: | ---: |
| No injected faults | 80.47% | 80.47% | 80.47% |
| Standard | 46.97% | 51.39% | 27.50% |
| Stress | 4.19% | 6.76% | 0.24% |

**Why confirm a fault twice?** Acting immediately improved standard on-time delivery by 4.42 points but triggered 2,909 interventions on false alerts. In this simulation false alerts last one check, so requiring two checks filters them all.

**Where does recovery fail?** Under stress, the full controller stopped on 71.96% of maps. Fault duration, repair probabilities and cycle costs are simulated assumptions. These results do not establish reliability on physical robots.

[Reference summaries](reference-v1.json) cover 10,000 maps × 3 profiles × 7 configurations, or 210,000 simulated episodes. On-time delivery means completing pickup and delivery within 45 cycles. Each navigation step, check or repair attempt costs one cycle. See the [protocol and scoring rules](GUIDE.md#benchmark-protocol).

## Reproduce a result

In the [browser](https://lvmtl.github.io/embodied-recovery/benchmark.html), select **Standard** under **Reference results**, then **Run experiment**. Download episode-level CSV or JSON when the run finishes.

For a quick local check, use Node.js 22.18 or newer. No npm install is required.

```sh
git clone https://github.com/lvmtl/embodied-recovery.git
cd embodied-recovery
node run-benchmark.mjs 100 42 standard 45
```

The first 100 maps give **42%** on-time delivery for full recovery. To reproduce the full standard profile and save individual episodes, use a fresh output prefix.

```sh
node run-benchmark.mjs 10000 42 standard 45 standard-42
```

## Explore the code

| Start here | Purpose |
| --- | --- |
| [benchmark.js](benchmark.js) | Sample paired scenarios, score outcomes and compute intervals |
| [faults.js](faults.js) | Inject faults, diagnose observations and verify remedies |
| [simulation.js](simulation.js) | Plan routes, update memory and adjust speed |
| [physics.js](physics.js) · [warehouse.js](warehouse.js) | Simulate straight-line contacts and render the warehouse |
| [Python baseline](GUIDE.md#python-baseline) | Add a policy to a smaller static navigation experiment |

Run `node --test simulation.test.mjs` to check the simulation. For the local web app, run `python3 -m http.server 8000 --bind 127.0.0.1` and open [localhost:8000](http://127.0.0.1:8000/).

[Tests](https://github.com/lvmtl/embodied-recovery/actions) · [MIT license](LICENSE) · [Three.js](THREE-LICENSE.txt) · [cannon-es](CANNON-LICENSE.txt)

## Contribute

Try a new fault schedule, report a surprising outcome or add a recovery policy. [Start with a reproducible example](CONTRIBUTING.md). If you use the lab in a class or experiment, a GitHub star helps others discover it.
