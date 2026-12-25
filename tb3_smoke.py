"""Headless TurtleBot3 Burger recovery checks using the official Gazebo model."""
import argparse
from collections import deque
import json
import math
import os
from pathlib import Path
import signal
import subprocess
import tempfile
import time

import rclpy
from ament_index_python.packages import get_package_share_directory
from geometry_msgs.msg import Twist, TwistStamped
from nav_msgs.msg import Odometry
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan
from std_msgs.msg import String

from recovery_adapter import front_clearance

ROOT = Path(__file__).resolve().parent


class Experiment(Node):
    """Inject a command outage downstream of the unmodified recovery adapter."""
    def __init__(self, permanent):
        super().__init__("tb3_experiment")
        self.permanent = permanent
        self.request = self.create_publisher(Twist, "request", 10)
        self.motor = self.create_publisher(TwistStamped, "cmd_vel", 10)
        self.create_subscription(Twist, "drive", self.output, 10)
        self.create_subscription(Odometry, "odom", self.odometry, qos_profile_sensor_data)
        self.create_subscription(LaserScan, "scan", self.laser, qos_profile_sensor_data)
        self.create_subscription(String, "recovery_status", self.status, 10)
        self.scan_count = self.odom_count = 0
        self.gap = self.origin = self.x = self.speed = None
        self.start = self.injection = self.recovered = self.stopped = None
        self.states = []
        self.last_output = None
        self.retry_cap = None
        self.released = None
        self.wall_seen = False
        self.stationary = deque(maxlen=12)
        self.create_timer(.05, self.send)

    def laser(self, msg):
        self.gap = front_clearance(msg, .12)
        if self.gap is not None and math.isfinite(self.gap):
            self.scan_count += 1
            if 1.4 < self.gap < 2.6:
                self.wall_seen = True

    def odometry(self, msg):
        self.odom_count += 1
        self.x = msg.pose.pose.position.x
        self.speed = abs(msg.twist.twist.linear.x)
        if self.stopped is not None:
            self.stationary.append((self.x, self.speed))

    def status(self, msg):
        data = json.loads(msg.data)
        state = data["state"]
        if not self.states or self.states[-1] != state:
            self.states.append(state)
        if state == "retry":
            self.retry_cap = data["cap"]
        if state == "recovered" and self.injection is not None and self.recovered is None:
            self.recovered = time.monotonic()
        if state == "stopped" and self.stopped is None:
            self.stopped = time.monotonic()

    def output(self, msg):
        self.last_output = msg.linear.x
        cmd = TwistStamped()
        cmd.header.stamp = self.get_clock().now().to_msg()
        outage = self.injection is not None and (self.permanent or time.monotonic()-self.injection < 1.25)
        # Remove the fault after a latched stop and verify that even a
        # continuing request cannot restart the robot.
        if self.stopped is not None and self.permanent:
            outage = False
            if self.released is None:
                self.released = time.monotonic()
        if not outage:
            cmd.twist = msg
        self.motor.publish(cmd)

    def send(self):
        if self.start is None:
            if self.scan_count < 3 or self.odom_count < 3 or self.last_output is None:
                return
            self.start = time.monotonic()
            self.origin = self.x
        if self.injection is None and self.x - self.origin >= .15:
            self.injection = time.monotonic()
        msg = Twist()
        msg.linear.x = .18
        self.request.publish(msg)

    def check(self):
        if self.injection is None or "retry" not in self.states or not self.wall_seen:
            return False
        if self.permanent:
            if self.released is None or time.monotonic()-self.released < .8 or len(self.stationary) < 10:
                return False
            positions, speeds = zip(*self.stationary)
            return self.status_latched() and self.last_output == 0 and max(speeds) < .02 and max(positions)-min(positions) < .01
        return self.recovered is not None and self.x-self.origin >= .5

    def status_latched(self):
        return self.states[-1] == "stopped" and self.recovered is None

    def report(self):
        return {"model": "TurtleBot3 Burger", "scenario": "permanent" if self.permanent else "transient",
                "states": self.states, "wall_detected": self.wall_seen, "retry_cap_mps": self.retry_cap, "scans": self.scan_count, "odometry": self.odom_count,
                "distance_m": round(self.x-self.origin, 4) if self.origin is not None else None,
                "last_output_mps": self.last_output, "speed_mps": self.speed,
                "recovery_s": round(self.recovered-self.injection, 3) if self.recovered else None,
                "stop_s": round(self.stopped-self.injection, 3) if self.stopped and self.injection else None}


def run(permanent):
    share = Path(get_package_share_directory("turtlebot3_gazebo"))
    models = str(share / "models")
    env = dict(os.environ, GZ_SIM_RESOURCE_PATH=models + ":" + os.getenv("GZ_SIM_RESOURCE_PATH", ""),
               GZ_PARTITION="tb3_recovery_" + str(os.getpid()))
    config = share / "params/turtlebot3_burger_bridge.yaml"
    commands = [
        ["gz", "sim", "-s", "-r", "--headless-rendering", "-v", "3", str(ROOT/"tb3.world")],
        ["ros2", "run", "ros_gz_bridge", "parameter_bridge", "--ros-args", "-p", "config_file:="+str(config)],
        ["python3", str(ROOT/"recovery_adapter.py"), "--ros-args", "-p", "radius:=0.12", "-p", "speed_limit:=0.22"],
    ]
    rclpy.init()
    probe = Experiment(permanent)
    children = []
    with tempfile.TemporaryDirectory() as tmp:
        try:
            for i, command in enumerate(commands):
                log = open(Path(tmp)/str(i), "w+")
                children.append((subprocess.Popen(command, env=env, stdout=log, stderr=subprocess.STDOUT,
                                                  start_new_session=True), log))
            deadline = time.monotonic()+90
            while time.monotonic()<deadline:
                rclpy.spin_once(probe, timeout_sec=.1)
                if any(proc.poll() is not None for proc, _ in children):
                    raise RuntimeError("A simulation process exited unexpectedly")
                if probe.check():
                    record = probe.report()
                    record["verified"] = True
                    if permanent:
                        positions, speeds = zip(*probe.stationary)
                        record["post_release_drift_m"] = max(positions)-min(positions)
                        record["post_release_peak_mps"] = max(speeds)
                    print(json.dumps(record), flush=True)
                    return
            raise RuntimeError("Timed out: "+json.dumps(probe.report()))
        except Exception:
            for _, log in children:
                log.seek(0)
                print(log.read()[-3500:], flush=True)
            raise
        finally:
            for _ in range(4):
                probe.motor.publish(TwistStamped())
                time.sleep(.05)
            for process, _ in children:
                if process.poll() is None:
                    os.killpg(process.pid, signal.SIGINT)
            for process, log in children:
                try:
                    process.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait()
                log.close()
            probe.destroy_node()
            rclpy.shutdown()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--permanent", action="store_true")
    run(parser.parse_args().permanent)
