# ROS 2 autonomous recovery (v1.2)

This extension provides a closed-loop simulated pickup and delivery task with obstacle sensing, replanning, fault diagnosis and a learned motion-recovery selector. It uses ROS 2 Jazzy rclpy and MuJoCo 3.3.7. The existing five-policy browser lab remains available independently.

## Run

On an Ubuntu 24.04 ROS 2 Jazzy installation, source the ROS environment, install MuJoCo in the Python environment used by ROS, and run:

```sh
source /opt/ros/jazzy/setup.bash
python3 -m pip install mujoco==3.3.7
python3 ros2_recovery.py --seed 42
python3 ros2_recovery.py --seed 42 --permanent
```

For an isolated Linux environment, use the official image:

```sh
docker build -f Dockerfile.ros2 -t embodied-recovery:jazzy .
docker run --rm embodied-recovery:jazzy
docker run --rm embodied-recovery:jazzy python3 ros2_recovery.py --permanent
```

The two ROS nodes exchange sequenced observations and commands. Each command is accepted once. The simulator publishes odometry on /odom and health status on /diagnostics. The diagnostic controller uses missing scans, pose error and drive readiness to select a backup, calibration or restart, then checks again before moving. After six failed checks it stops. The speed policy uses the frozen v1.1 table and previous motion telemetry. Its initial speed is 1.5 m/s. The navigation controller uses BFS and a map updated from local observations. Each successful cardinal leg uses MuJoCo contact dynamics and then snaps to the docking grid.

| Topic | Type | Purpose |
| --- | --- | --- |
| /recovery/observation | std_msgs/String (JSON) | Sequence, position, goal, local scan, health, contact feedback |
| /recovery/command | std_msgs/String (JSON) | Sequence, move target and speed, repair or stop |
| /odom | nav_msgs/Odometry | Simulated grid-centre pose |
| /diagnostics | diagnostic_msgs/DiagnosticArray | Health and episode counters |

The default executable spins two nodes in a single process using the ROS executor and DDS topic interfaces. The system is a simulation research prototype with discrete grid navigation, a simplified longitudinal chassis, perfect docking localization outside injected faults and scripted repair effects. It has no hardware driver, SLAM, continuous differential-drive model or Nav2 integration. The learned component selects motion speeds, while diagnosis and device recovery use explicit rules. Its deployment contexts can differ from training because it receives observations from variable-speed legs. The ROS topics are intended for the simulator.

## Expanded transfer suite

`expanded_transfer.py` runs 120 seeded cases with continuously varied friction, mass and obstacle clearance, using the frozen v1.1 policy and four paired configurations. Each engine simulates five actions per case (1,200 physical simulations in total), including the shared probe. Recovery outcomes exclude the first probe, as in v1.1. See [results](transfer-v1.2.json) for per-action measurements and aggregates.

| Policy | Cannon impacts / 120 | MuJoCo impacts / 120 | MuJoCo mean cost |
| --- | ---: | ---: | ---: |
| Fixed 3 m/s | 46 | 46 | 2.5816 |
| Fixed 1.5 m/s | 0 | 0 | 1.1024 |
| Rule | 3 | 5 | 1.1778 |
| Learned | 2 | 4 | 1.1867 |

All cases docked in both engines. On this wider suite the learned policy has slightly fewer impacts than the rule, with a higher MuJoCo mean cost. Conservative speed has the lowest MuJoCo cost under the chosen penalty. The study does not show universal improvement.

## Navigation experiment

Run `python3 autonomous.py` to repeat 30 complete pickup and delivery episodes and one persistent-sensor-failure case. The reference [navigation report](navigation-v1.2.json) records 30/30 deliveries, 90 repairs and zero observed impact legs; the persistent failure triggers a stop after eight cycles. These are core simulation results. The ROS 2 transport is separately checked by the two-node executable.
