# Research notes

[Project overview](README.md)

## v1.3 continuous navigation

[Continuous recovery report](https://lvmtl.github.io/embodied-recovery/NAV2.html) · [SLAM and Nav2 setup](NAV2.md)

A continuous MuJoCo base exposes ROS 2 odometry, laser scans, velocity commands and TF. Official SLAM Toolbox and Nav2 launch through a reproducible integration harness. A learned speed selector was trained on 60 scenarios and evaluated on 120 held-out braking cases. It docked in 117 cases with zero impacts, matching the rule baseline while reducing average recovery time by 21.48%.

## v1.2 ROS 2 extension

[ROS 2 experiment report](https://lvmtl.github.io/embodied-recovery/ROS2.html) · [Setup and protocol](ROS2.md)

A ROS 2 Jazzy simulation controller navigates to pickup and delivery goals, diagnoses range, pose and drive faults, verifies repairs, and selects motion speed using the learned v1.1 policy. The extended transfer suite evaluates 120 new matched braking cases in two engines. The learned controller has 4 impacts in MuJoCo, versus 5 for the rule and zero for conservative speed. The 30 simulated warehouse episodes all delivered, and a persistent sensor failure triggered a safe stop.

## v1.1 research extension

[Cross-engine results](https://lvmtl.github.io/embodied-recovery/TRANSFER.html) · [Literature review and experimental protocol](RESEARCH.md)

A recovery speed selector learned from cannon-es outcomes and transferred without retraining to MuJoCo 3.3.7. In ten held-out braking cases it recorded zero impacts in both engines and docked in all ten. The fixed 3 m/s baseline recorded seven impacts in each engine. The comparison scores recovery attempts after an initial probe; the sample is small and the model is a simplified chassis.

