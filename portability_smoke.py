"""Exercise the adapter over ROS topics with two independent simulated plants."""
import json
import math
import time
import rclpy
from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
from sensor_msgs.msg import LaserScan
from std_msgs.msg import String
from rclpy.node import Node
from rclpy.parameter import Parameter
from rclpy.executors import SingleThreadedExecutor
from recovery_adapter import Recovery


class Plant(Node):
    def __init__(self, model, permanent):
        super().__init__("test_plant")
        self.model = model
        self.permanent = permanent
        self.base = None
        if model == "mujoco":
            from continuous_base import Base
            self.base = Base()
        self.position = self.velocity = self.command = 0.
        self.trigger = self.recovery = None
        self.status = ""
        self.request = self.create_publisher(Twist, "request", 10)
        self.odom = self.create_publisher(Odometry, "odom", 10)
        self.scan = self.create_publisher(LaserScan, "scan", 10)
        self.create_subscription(Twist, "drive", self.drive, 10)
        self.create_subscription(String, "recovery_status", self.report, 10)
        self.create_timer(.02, self.tick)

    def drive(self, msg):
        self.command = msg.linear.x

    def report(self, msg):
        self.status = json.loads(msg.data)["state"]
        if self.status == "recovered" and self.recovery is None:
            self.recovery = time.monotonic() - self.trigger

    def tick(self):
        now = time.monotonic()
        if self.trigger is None and self.position >= .2:
            self.trigger = now
        stalled = self.trigger is not None and (self.permanent or now - self.trigger < 1.25)
        target = 0. if stalled else self.command
        if self.base:
            for _ in range(2):
                self.base.step(target, 0.)
            self.position = float(self.base.data.qpos[0])
            self.velocity = float(self.base.data.qvel[0])
            ranges = self.base.scan().tolist()
        else:
            # Independent wheel-speed model with a first-order motor response.
            self.velocity += .25 * (target - self.velocity)
            self.position += .02 * self.velocity
            ranges = [3. - self.position] * 360
        scan = LaserScan(angle_min=-math.pi, angle_increment=math.tau / len(ranges),
                         range_min=.05, range_max=9., ranges=ranges)
        self.scan.publish(scan)
        odom = Odometry()
        odom.twist.twist.linear.x = self.velocity
        self.odom.publish(odom)
        request = Twist()
        request.linear.x = .3
        self.request.publish(request)


def exercise(model, mode, permanent=False):
    plant = Plant(model, permanent)
    adapter = Recovery(parameter_overrides=[Parameter("policy", value=mode)])
    executor = SingleThreadedExecutor()
    executor.add_node(plant)
    executor.add_node(adapter)
    start = time.monotonic()
    try:
        while time.monotonic() - start < 12:
            executor.spin_once(timeout_sec=.1)
            if plant.position >= .8 or (plant.status == "stopped" and plant.command == 0):
                break
        result = dict(model=model, policy=mode, permanent=permanent, state=plant.status,
                      distance=round(plant.position, 3), elapsed=round(time.monotonic()-start, 3),
                      recovery_seconds=round(plant.recovery, 3) if plant.recovery else None)
        if permanent:
            assert plant.status == "stopped" and plant.command == 0, result
        else:
            assert plant.position >= .8 and plant.recovery is not None, result
        if plant.base:
            assert plant.base.total_impacts == 0
        return result
    finally:
        executor.shutdown()
        adapter.destroy_node()
        plant.destroy_node()


if __name__ == "__main__":
    rclpy.init()
    try:
        results = [exercise(model, mode, permanent) for model in ("mujoco", "kinematic")
                   for mode, permanent in (("learned", False), ("rule", False), ("learned", True))]
        print(json.dumps(results, indent=2))
    finally:
        rclpy.shutdown()
