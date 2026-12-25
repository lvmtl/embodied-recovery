"""Simulation-only ROS 2 velocity adapter. No dependency on a physics engine."""
import math
import time
from pathlib import Path
import json

import rclpy
from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
from sensor_msgs.msg import LaserScan
from std_msgs.msg import String
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data


def front_clearance(scan, radius):
    """Return the nearest valid range within 15 degrees of the forward axis."""
    ranges = []
    for i, value in enumerate(scan.ranges):
        angle = scan.angle_min + i * scan.angle_increment
        if abs(math.remainder(angle, math.tau)) <= math.pi / 12:
            if scan.range_min <= value <= scan.range_max:
                ranges.append(value)
            elif value == math.inf:
                ranges.append(scan.range_max)
    return min(ranges) - radius if ranges else None


class Recovery(Node):
    def __init__(self, **kwargs):
        super().__init__("recovery_adapter", **kwargs)
        self.radius = self.declare_parameter("radius", 0.19).value
        self.limit = self.declare_parameter("speed_limit", 0.4).value
        self.mode = self.declare_parameter("policy", "learned").value
        if self.mode not in ("learned", "rule", "observe") or self.radius <= 0 or self.limit <= 0:
            raise ValueError("Invalid policy or chassis parameters")
        path = Path(__file__).with_name("continuous-v1.3.json")
        self.table = {tuple(row["context"]): row["speed"] for row in json.loads(path.read_text())["policy"]}
        self.output = self.create_publisher(Twist, "drive", 10)
        self.status = self.create_publisher(String, "recovery_status", 10)
        self.command = self.odom = self.scan = None
        self.state = "ready"
        self.since = self.started = None
        self.cap = self.limit
        self.create_subscription(Twist, "request", self.on_command, 10)
        self.create_subscription(Odometry, "odom", self.on_odom, qos_profile_sensor_data)
        self.create_subscription(LaserScan, "scan", self.on_scan, qos_profile_sensor_data)
        self.create_timer(0.05, self.tick)

    def on_command(self, msg):
        self.command = time.monotonic(), msg.linear.x, msg.angular.z

    def on_odom(self, msg):
        self.odom = time.monotonic(), abs(msg.twist.twist.linear.x)

    def on_scan(self, msg):
        self.scan = time.monotonic(), front_clearance(msg, self.radius)

    def decide(self, now):
        if self.state == "stopped":
            return 0., 0.
        if any(item is None or now - item[0] > .4 for item in (self.command, self.odom, self.scan)):
            self.state = "missing_input"
            self.since = None
            return 0., 0.
        _, v, w = self.command
        speed, gap = self.odom[1], self.scan[1]
        if gap is None or not all(math.isfinite(x) for x in (v, w, speed, gap)) or gap < .12:
            self.state = "blocked"
            self.since = None
            return 0., 0.
        if self.state in ("missing_input", "blocked"):
            self.state = "ready"
        if self.mode != "observe" and v > .1 and speed < .035:
            if self.since is None:
                self.since = now
            if now - self.since >= .6 and self.state != "retry":
                key = (int(speed < .30), int(gap < .45))
                self.cap = min(self.limit, self.table.get(key, .15) if self.mode == "learned" else .15)
                self.state = "retry"
                self.started = now
            if self.state == "retry" and now - self.started > 1.5:
                self.state = "stopped"
                return 0., 0.
        else:
            self.since = None
            if self.state == "retry" and speed >= .035:
                self.state = "recovered"
        return max(-self.cap, min(self.cap, v)), w

    def tick(self):
        msg = Twist()
        msg.linear.x, msg.angular.z = self.decide(time.monotonic())
        self.output.publish(msg)
        self.status.publish(String(data=json.dumps({"state": self.state, "cap": self.cap})))


def main():
    rclpy.init()
    node = Recovery()
    try:
        rclpy.spin(node)
    finally:
        node.output.publish(Twist())
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == "__main__":
    main()
