# Contributing to Embodied Recovery

## Share a reproducible failure

Open an [issue](https://github.com/lvmtl/embodied-recovery/issues/new) with the commit, browser or runtime, seed, settings, expected behavior and observed result. For the warehouse lab, include the first divergent step and a sanitized JSON trace. For the benchmark, include the profile, cycle budget, map index and configuration. Remove any credentials before sharing.

## Try a recovery change

Start with a small experiment on the same 100 maps before and after your change. Use Node.js 22.18 or later.

```sh
node run-benchmark.mjs 100 42 standard 45
node --test simulation.test.mjs
```

The baseline full controller delivers on time on 42 of these maps. To test a new intervention, edit [faults.js](faults.js) and add a focused case in [simulation.test.mjs](simulation.test.mjs). Keep the fault schedule shared across configurations. Report delivery, impacts and stops alongside any speed gains.

For a new navigation strategy, follow the [Python example](GUIDE.md#try-a-two-observation-memory). For ROS changes, use the [integration guide](NAV2.md) and include the run output.

Submit a focused pull request with the reproduction command, observed results and any limitations.
