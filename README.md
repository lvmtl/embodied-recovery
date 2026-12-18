# Embodied Recovery

A small, reproducible research benchmark for memory-based recovery in partially observable embodied agents.

[中文说明](README.zh-CN.md)

An agent must navigate an unknown grid, collect an object, and deliver it. It observes adjacent obstacles and its own position. Movement can fail stochastically. Two policies share the same optimistic shortest-path planner: a reactive baseline observes only the current neighborhood, while the memory policy accumulates observed obstacles and replans using updated observations.

## Quick start

Python 3.10+ · No runtime dependencies · CPU only

```bash
python -m pip install -e .
embodied-recovery --episodes 100 --output results/run.json
python -m unittest discover -s tests -v
```

Without installation:

```bash
PYTHONPATH=src python -m embodied_recovery.cli --episodes 100
```

## Reproducible baseline

100 paired layouts, seeds 0–99, 9×9 grid, 12% movement-slip probability, 100-action budget per episode.

| Policy | Success rate | Mean steps (all episodes) | Mean steps (successful) |
|---|---:|---:|---:|
| Reactive | 13% | 91.00 | 30.77 |
| Memory | 100% | 38.62 | 38.62 |

The full per-episode report is in [results/example.json](results/example.json). Mean steps over all episodes include failed episodes stopped at the budget. Successful-only means describe different subsets and should not be compared in isolation. Seeds are paired by layout. Action noise comes from a separately seeded per-episode random stream, so divergent trajectories can experience different failures.

These are toy-grid baseline results. The reactive planner can revisit states because it loses previously seen walls. The comparison isolates persistent obstacle memory; both policies already replan following each observation. It does not isolate an additional verification mechanism or establish performance on physical robots or large-language-model agents.

## Experiment options

```bash
embodied-recovery --episodes 200 --seed 100 --size 11 --budget 200 --slip 0.2 --output results/noisy.json
```

The JSON report includes configuration, aggregate metrics and every episode. Tasks are guaranteed reachable via the clear perimeter and entry points.

## Repository layout

- `world.py`: observations, movement failures, pickup and delivery.
- `agents.py`: shared BFS planner and two matched policies.
- `benchmark.py`: paired evaluation and metrics.
- `cli.py`: reproducible command-line entry point.
- `tests/`: deterministic unit and integration tests.

## Research extensions

- Add moving obstacles and memory invalidation.
- Compare explicit failure diagnosis and adaptive replanning against both baselines.
- Track spatial belief uncertainty and memory capacity.
- Add a richer simulator adapter (e.g. AI2-THOR or ManiSkill).

See [LICENSE](LICENSE).
