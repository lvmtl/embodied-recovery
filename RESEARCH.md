# Research positioning and transfer study (v1.1)

## Related work

| Work | Focus | Relationship to this project |
| --- | --- | --- |
| [FailBench / Failing Gracefully](https://github.com/ducmngx/FailBench) ([paper](https://cs.gmu.edu/~xiao/papers/failure_mitigation.pdf)) | Failure injection and mitigation in MuJoCo robot tasks | Closest prior work on hardware failure simulation. Compare failure and mitigation protocols in future work. |
| [LIBERO-Recover](https://arxiv.org/abs/2609.05178) | Recovery in manipulation models | Evaluates recovery beyond nominal task completion. Our task is mobile navigation and braking. |
| [RoboMIND](https://arxiv.org/abs/2412.13877) | Multi-embodiment demonstrations, including failures | Provides real-world failure trajectories for learning. Our training data is synthetic. |
| [RecoverBench](https://huggingface.co/datasets/ErrorRecovery/ErrorRecoveryBenchmark) | Injected manipulation errors and recovery trajectories | Illustrates reproducible post-error states. Our paired cases are small braking experiments. |
| [FailBench (visual success judgment)](https://arxiv.org/abs/2609.03611) | Visual recognition of manipulation failure | Detection is complementary to our response selection. |

Our proposed contribution is an accessible, paired navigation-recovery benchmark with explicit costs, individual component ablations and a cross-engine study of learned braking recovery. The literature reviewed establishes substantial related work. Novelty and generalization beyond this simulator require further evaluation.

## v1.1 experiment

The existing browser laboratory still runs five navigation policies and v1.0 recovery benchmarks. A separate CPU experiment tests motion recovery using cannon-es and [MuJoCo 3.3.7](https://github.com/google-deepmind/mujoco).

The five surface friction coefficients, two masses and three obstacle clearances yield 30 distinct cases. A fixed seed splits them into 20 training and 10 held-out cases. Each action commands one of five speeds. Both engines model a nonrotating spherical body on a flat surface, a vertical slide for normal contact, and one metre of travel with a coast phase and a docking servo. MuJoCo uses its own contact solver. This isolates longitudinal braking, not full robot navigation or hardware repair.

A contextual bandit learns the average cost of each speed from 6,000 sampled historical transitions in cannon-es. The context comes from the previous 3 m/s probe: impact and binned overshoot. It does not receive friction, clearance or mass. Exploration is epsilon-greedy (25%); an unseen context uses a conservative speed of 1.5 m/s. The cost is seconds + 4 per impact + 10 for failed docking. Learning is based on repeated sampling of 100 unique training case/action combinations. The trained lookup table is frozen before evaluation. Every policy receives the same probe; the table below scores the subsequent recovery attempt only. Probe costs and collisions are excluded, so the result does not establish collision-free operation from startup.

| Policy | cannon-es impacts / 10 | MuJoCo impacts / 10 | MuJoCo mean seconds |
| --- | ---: | ---: | ---: |
| Fixed 3 m/s | 7 | 7 | 0.943 |
| Fixed 1.5 m/s | 0 | 0 | 1.097 |
| Rule-based response | 1 | 1 | 0.969 |
| Learned response | 0 | 0 | 0.979 |

All 10 cases docked for each policy in both engines. The learned response completed the second leg about 10.7% faster than fixed 1.5 m/s in MuJoCo while both had zero observed impacts. These are descriptive counts from a small matched suite; they do not demonstrate statistical superiority or real-robot safety. The test cases share levels of the training factors, and the physical model is deliberately simplified.

## Reproduce

Requires Node.js 22.18+ and Python 3.10+ with an available MuJoCo wheel.

```sh
python -m pip install "mujoco==3.3.7"
python mujoco_recovery.py --output transfer-v1.1.json
```

The [report](transfer-v1.1.json) contains the split, learned policy, individual MuJoCo measurements and aggregate scores. No GPU, LLM or network endpoint is needed at runtime.
