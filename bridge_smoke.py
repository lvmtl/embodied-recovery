"""Verify the continuous ROS bridge independently of the navigation stack."""
import json
import time
import rclpy
from rclpy.node import Node
from rclpy.executors import SingleThreadedExecutor
from rclpy.qos import qos_profile_sensor_data
from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
from sensor_msgs.msg import LaserScan
from diagnostic_msgs.msg import DiagnosticArray
from nav2_bridge import Bridge

class Probe(Node):
    def __init__(self):
        super().__init__('bridge_probe')
        self.x=0.
        self.scan_count=0
        self.recovered=False
        self.pub=self.create_publisher(Twist,'cmd_vel',10)
        self.create_subscription(Odometry,'odom',self.odom,10)
        self.create_subscription(LaserScan,'scan',self.scan,qos_profile_sensor_data)
        self.create_subscription(DiagnosticArray,'diagnostics',self.health,10)
        self.create_timer(.05,self.move)
    def move(self):
        msg=Twist()
        msg.linear.x=.25
        self.pub.publish(msg)
    def odom(self,msg):self.x=msg.pose.pose.position.x
    def scan(self,msg):
        if len(msg.ranges)==180:self.scan_count+=1
    def health(self,msg):
        for status in msg.status:
            for pair in status.values:
                if pair.key=='recovered':self.recovered|=pair.value=='True'

def main():
    rclpy.init()
    bridge,probe=Bridge(),Probe()
    executor=SingleThreadedExecutor()
    executor.add_node(bridge)
    executor.add_node(probe)
    try:
        deadline=time.monotonic()+20
        while time.monotonic()<deadline and not (probe.x>.8 and probe.recovered):
            executor.spin_once(timeout_sec=.1)
        report={'distance':probe.x,'scan_messages':probe.scan_count,'recovered':probe.recovered,'impacts':bridge.base.total_impacts}
        print(json.dumps(report))
        assert probe.x>.8 and probe.recovered and probe.scan_count>10 and not bridge.base.total_impacts,report
    finally:
        executor.shutdown()
        probe.destroy_node()
        bridge.destroy_node()
        rclpy.shutdown()

if __name__=='__main__':main()
