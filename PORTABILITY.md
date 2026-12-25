# Connect a ROS 2 simulator

The [adapter](recovery_adapter.py) runs on ROS 2 Jazzy with standard messages and the saved policy table. It imports neither MuJoCo nor Nav2. The [test harness](portability_smoke.py) injects stalls in the simulated plant, outside the controller. Use a private simulation namespace. This prototype has no hardware safety certification.

## Reproduce the six runs

From the repository root, build the Jazzy image and mount the repository read-only. The harness runs both models with a learned and a fixed retry speed, then tests permanent stalls with the learned policy.

```sh
docker build -f Dockerfile.ros2 -t embodied-recovery:jazzy .
docker run --rm -v "$PWD:/lab:ro" embodied-recovery:jazzy python3 portability_smoke.py
```

## Connect a different simulator

Source Jazzy and run the adapter from this checkout. Keep the policy JSON beside the script. Route the planner output to a dedicated input topic and make the adapter the sole publisher to the simulated drive. Use separate topics to avoid feedback loops.

```sh
python3 recovery_adapter.py --ros-args -r __ns:=/sim \
  -r request:=planner_cmd -r drive:=cmd_vel -r odom:=wheel_odom -r scan:=laser \
  -p radius:=0.19 -p speed_limit:=0.4 -p policy:=learned
```

| Relative topic | Type | Direction |
| --- | --- | --- |
| request | geometry_msgs/Twist | Input from planner |
| odom | nav_msgs/Odometry | Input, forward velocity in m/s |
| scan | sensor_msgs/LaserScan | Input, zero angle points forward |
| drive | geometry_msgs/Twist | Output to simulator |
| recovery_status | std_msgs/String | JSON state and speed cap |

Set the radius in metres and the speed limit in m/s. The laser should be centred on the chassis. The node uses message arrival times and a 20 Hz wall-clock timer. Any missing or stale input over 0.4 s, invalid forward scan or gap below 0.12 m requests zero velocity. Use a simulator-side command watchdog for process loss.

A forward demand above 0.1 m/s with measured speed below 0.035 m/s for 0.6 s triggers a limited retry. The learned policy uses the v1.3 table indexed by speed and front clearance, with 0.15 m/s as the fallback. The rule uses 0.15 m/s. The observe mode bypasses stall recovery. A retry that remains stalled for 1.5 s latches a stop. Restart the node only after clearing the fault. The adapter limits forward speed and passes yaw commands through. It does not plan routes, reset a motor or check the rear and sides.

## What was tested

The same ROS node ran on a continuous MuJoCo base and a separate first-order velocity model. Both received a 0.30 m/s request. At 0.20 m the plant suppressed drive for 1.25 s or indefinitely. The temporary cases had to reach 0.80 m with a recovery event. The persistent cases had to stop with a zero command. The simple plant uses synthetic range readings. The simulated actuator resumes independently after the temporary fault.

[Measured results](portability-results.json) record one run per condition. Elapsed time includes startup. Recovery time runs from injection to the first recovered status. Timing varies with scheduling. The two models exercise the same message contract. The [TurtleBot3 Gazebo study](TB3.md) covers a third simulated base. Physical robots remain untested.
