# TurtleBot3 Burger in Gazebo Harmonic

The v1.4 experiment connects the existing ROS 2 recovery adapter to the [ROBOTIS Jazzy simulator](https://github.com/ROBOTIS-GIT/turtlebot3_simulations/tree/jazzy/turtlebot3_gazebo). The headless world contains the official Burger model, a floor and a front wall. Gazebo generates the wheel odometry and laser scans. The test never substitutes synthetic sensor messages.

## Recorded results

These [two runs](tb3-results.json) used ROS 2 Jazzy and the Ubuntu ARM64 package `ros-jazzy-turtlebot3-gazebo` version 2.3.7. Both detected the front wall.

| Outage | Outcome | Time from injection | Travel | Scans |
| --- | --- | ---: | ---: | ---: |
| Transient | Recovered | 1.387 s | 0.5015 m | 24 |
| Persistent | Latched stop | 2.222 s | 0.1550 m | 23 |

After the gate reopened, the adapter continued to send zero velocity. Peak speed and drift were below 0.0001 m/s and 0.0001 m. The learned retry cap was 0.22 m/s in both runs, above the 0.18 m/s request. These trials verify recovery and stop behavior without measuring a speed improvement from learning.

## Run both trials

Use Docker with BuildKit and a Linux container backend. The image installs the official Jazzy packages and software rendering dependencies. No external world assets are needed at runtime.

```sh
docker build -f Dockerfile.tb3 -t embodied-recovery:tb3 .
docker run --rm embodied-recovery:tb3
docker run --rm embodied-recovery:tb3 python3 tb3_smoke.py --permanent
```

Each run starts a fresh Gazebo server, ROS bridge, recovery node and experiment node. The experiment publishes a 0.18 m/s forward request. The adapter receives `/scan` and `/odom`, then publishes `/drive`. The experiment converts this Twist to the stamped command expected by the official `/cmd_vel` bridge. The adapter uses a 0.12 m radius and a 0.22 m/s speed limit.

## Fault protocol

The test waits for valid sensor data, detects the wall and starts the command outage after 0.15 m of travel. The fault gate sends zero velocity downstream while the adapter continues to receive requests and live sensor data.

- **Transient outage** lasts 1.25 wall-clock seconds. The test requires a retry, a recovered state and at least 0.50 m of total travel.
- **Persistent outage** continues until the adapter latches a stop. The gate then reopens while the request remains positive. The test requires zero adapter output, no restart, less than 0.01 m drift and peak speed below 0.02 m/s over the final odometry window.

The script reports time from injection to recovery or stop, travel distance and sensor counts. A missing sensor stream, missing retry, premature process exit or timeout fails the run. The timer uses host time, so simulator throughput affects measured latency. The test covers a simulated command outage on a straight path. A physical deployment needs its own watchdog and safety validation.

[Adapter interface](PORTABILITY.md) · [Test harness](tb3_smoke.py) · [World](tb3.world)
