# SLAM, Nav2 and continuous recovery (v1.3)

The browser benchmark, five-policy lab, earlier MuJoCo experiments and ROS 2 discrete warehouse remain available. This extension connects a simulated continuous planar base to ROS 2 Jazzy navigation.

## Run the integration

Build the base ROS 2 image first, followed by the Nav2 image.

```sh
docker build -f Dockerfile.ros2 -t embodied-recovery:jazzy .
docker build -f Dockerfile.nav2 -t embodied-recovery:nav2 .
docker run --rm -v "$PWD:/lab:ro" embodied-recovery:nav2 python3 nav2_smoke.py
```

The smoke test starts the MuJoCo bridge, official SLAM Toolbox online asynchronous mapper and official Nav2 navigation launch. It sends a NavigateToPose action after mapping begins, injects a drive dropout during travel, checks the recovery diagnostic and requires successful navigation. It cleans up child processes and prints diagnostic logs on failure. The code uses the installed Nav2 and SLAM default configuration with adjusted robot size, scan topic and frames.

The bridge consumes velocity commands, computes differential traction and steps MuJoCo at 100 Hz. It publishes continuous odometry, a 360-degree range scan, diagnostic status, and the odom-to-base and base-to-laser transforms required by SLAM. SLAM Toolbox produces the occupancy map and map-to-odom transform. Nav2 plans and controls the robot through the velocity interface.

The base is constrained to planar motion. Left and right wheel surface speeds have rate limits and traction forces are clipped using a friction coefficient. MuJoCo integrates translation, rotation and obstacle contact. The model uses a single chassis geometry and a lateral traction approximation, with simulated pose odometry and analytic lidar against matching rectangle geometry. It omits suspension, individual wheel contacts, sensor noise, and real-world actuation. The recovery logic diagnoses a commanded-motion stall, applies a simulated drive restart and selects a learned speed cap. Pose drift and range failure remain available in the v1.2 simulator.

## Integration validation status

The continuous bridge and the 120-case learning evaluation were verified locally. The local installation of full Nav2 and SLAM Toolbox was interrupted by an Ubuntu package mirror connection failure. The full navigation smoke test is provided through the dedicated GitHub Actions workflow. Check its latest run before treating end-to-end navigation as verified.

## Independent ROS 2 bridge check

```sh
docker run --rm -v "$PWD:/lab:ro" embodied-recovery:jazzy python3 bridge_smoke.py
```

The independent test passed on Jazzy with MuJoCo 3.3.7. It observed 80 laser messages, movement of 0.800 m, a successful simulated drive restart and zero impacts. This verifies the ROS message path and continuous dynamics independently of mapping and planning.

## Learning experiment

```sh
python -m pip install mujoco==3.3.7
python continuous_learning.py > continuous-v1.3.json
```

The experiment trains a tabular cost-minimizing context policy on 60 seeded scenarios, with 120 distinct held-out scenarios. Friction, mass and obstacle range vary. A prior approach probe measures speed and obstacle clearance. The policy selects one of four speed commands; each training scenario evaluates all four, with a 12-cycle-equivalent impact penalty and 8-unit docking failure penalty added to recovery seconds. The controller applies a braking command near the target and attempts low-speed correction when stalled. Every method shares the same probe. The online bridge reuses the learned lookup table after a stall; this is a different context from the braking test.

| Policy | Success / 120 | Impacts | Mean seconds |
| --- | ---: | ---: | ---: |
| Fast | 8 | 112 | 1.285 |
| Conservative | 120 | 0 | 4.070 |
| Rule | 117 | 0 | 2.121 |
| Learned | 117 | 0 | 1.665 |

Failure may terminate an episode early, so fast mean duration is not a success-only metric. The learned policy reduces average duration against the rule by 21.48% on this suite at equal success and impact counts. The conservative policy achieves higher success at a longer average duration. Results are specific to this control law and simulation distribution; the model is not a real-robot safety guarantee. [Episode data](continuous-v1.3.json) includes the split, policy and outcomes.

## References

- [Nav2: Navigating while mapping](https://docs.nav2.org/jazzy/tutorials/general_tutorials/navigation2_with_slam/navigation2_with_slam/)
- [Nav2 state estimation and TF](https://docs.nav2.org/jazzy/getting_started/navigation_concepts/state_estimation/)
- [MuJoCo](https://github.com/google-deepmind/mujoco)
