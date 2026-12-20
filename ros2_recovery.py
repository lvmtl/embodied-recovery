"""ROS 2 Jazzy transport for the autonomous warehouse simulation."""
import argparse
import json
from pathlib import Path

import rclpy
from rclpy.node import Node
from std_msgs.msg import String
from nav_msgs.msg import Odometry
from diagnostic_msgs.msg import DiagnosticArray, DiagnosticStatus, KeyValue

from autonomous import Controller, Warehouse

class Robot(Node):
    def __init__(self):
        super().__init__("recovery_controller")
        self.controller = Controller()
        self.commands = self.create_publisher(String,"recovery/command",10)
        self.create_subscription(String,"recovery/observation",self.receive,10)
        self.last = -1

    def receive(self, msg):
        observation = json.loads(msg.data)
        if observation["seq"]<=self.last:
            return
        self.last = observation["seq"]
        if observation["done"] or observation["stopped"]:
            return
        command = self.controller.decide(observation)
        command["seq"] = self.last
        self.commands.publish(String(data=json.dumps(command)))


class Simulator(Node):
    def __init__(self, seed, permanent):
        super().__init__("warehouse_simulator")
        self.world = Warehouse(seed,permanent)
        self.observations = self.create_publisher(String,"recovery/observation",10)
        self.odom = self.create_publisher(Odometry,"odom",10)
        self.diagnostics = self.create_publisher(DiagnosticArray,"diagnostics",10)
        self.create_subscription(String,"recovery/command",self.receive,10)
        self.create_timer(.1,self.publish)
        self.waiting = None

    def publish(self):
        obs = self.world.observe()
        self.waiting = obs["seq"]
        self.observations.publish(String(data=json.dumps(obs)))
        odom = Odometry()
        odom.header.stamp = self.get_clock().now().to_msg()
        odom.header.frame_id = "map"
        odom.child_frame_id = "base_link"
        odom.pose.pose.position.x, odom.pose.pose.position.y = map(float,obs["position"])
        odom.pose.pose.orientation.w = 1.
        self.odom.publish(odom)
        diagnostic = DiagnosticStatus(name="warehouse/health",hardware_id="simulated_chassis")
        diagnostic.level = DiagnosticStatus.ERROR if self.world.stopped else DiagnosticStatus.WARN if self.world.fault else DiagnosticStatus.OK
        diagnostic.message = self.world.fault or ("stopped" if self.world.stopped else "ready")
        diagnostic.values = [KeyValue(key=k,value=str(v)) for k,v in self.world.summary().items()]
        self.diagnostics.publish(DiagnosticArray(status=[diagnostic]))

    def receive(self,msg):
        command = json.loads(msg.data)
        if command.get("seq")!=self.waiting or self.world.done or self.world.stopped:
            return
        self.waiting = None
        self.world.apply(command)


def main():
    import time
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed",type=int,default=42)
    parser.add_argument("--permanent",action="store_true")
    parser.add_argument("--output",type=Path)
    args = parser.parse_args()
    rclpy.init(args=[])
    simulator, controller = Simulator(args.seed,args.permanent), Robot()
    executor = rclpy.executors.SingleThreadedExecutor()
    executor.add_node(simulator)
    executor.add_node(controller)
    deadline = time.monotonic()+90
    try:
        while time.monotonic()<deadline and not (simulator.world.done or simulator.world.stopped) and simulator.world.step<150:
            executor.spin_once(timeout_sec=.2)
        result = simulator.world.summary()
        payload = json.dumps(result)
        print(payload,flush=True)
        if args.output:
            args.output.write_text(payload+"\n")
        assert result["stopped"] if args.permanent else result["delivered"],result
    finally:
        executor.shutdown()
        simulator.destroy_node()
        controller.destroy_node()
        rclpy.shutdown()

if __name__=="__main__":
    main()
