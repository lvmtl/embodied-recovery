"""ROS 2 interface for continuous MuJoCo planar simulation."""
import json
import math
import time
from pathlib import Path
import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from geometry_msgs.msg import Twist, TwistStamped, TransformStamped
from sensor_msgs.msg import LaserScan
from nav_msgs.msg import Odometry
from diagnostic_msgs.msg import DiagnosticArray, DiagnosticStatus, KeyValue
from tf2_ros import TransformBroadcaster, StaticTransformBroadcaster
from continuous_base import Base, DT

class Bridge(Node):
    def __init__(self):
        super().__init__('continuous_base')
        self.base=Base()
        self.command=(0.,0.)
        self.command_time=0.
        self.fault=False
        self.injected=False
        self.recovered=False
        self.stall_ticks=0
        self.cap=.40
        self.policy={tuple(r['context']):r['speed'] for r in json.loads(
            Path(__file__).with_name('continuous-v1.3.json').read_text())['policy']}
        self.scan_pub=self.create_publisher(LaserScan,'scan',qos_profile_sensor_data)
        self.odom_pub=self.create_publisher(Odometry,'odom',10)
        self.health=self.create_publisher(DiagnosticArray,'diagnostics',10)
        self.tf=TransformBroadcaster(self)
        self.static=StaticTransformBroadcaster(self)
        self.create_subscription(Twist,'cmd_vel',self.receive,10)
        self.create_subscription(TwistStamped,'cmd_vel_stamped',lambda m:self.receive(m.twist),10)
        frame=TransformStamped()
        frame.header.stamp=self.get_clock().now().to_msg()
        frame.header.frame_id='base_link'
        frame.child_frame_id='laser'
        frame.transform.translation.z=.2
        frame.transform.rotation.w=1.
        self.static.sendTransform(frame)
        self.ticks=0
        self.create_timer(DT,self.tick)

    def receive(self,msg):
        self.command=(max(-.4,min(.4,msg.linear.x)),max(-1.,min(1.,msg.angular.z)))
        self.command_time=time.monotonic()

    def tick(self):
        self.ticks+=1
        v,w=self.command if time.monotonic()-self.command_time<.5 else (0.,0.)
        x,y,yaw=map(float,self.base.data.qpos)
        speed=float(math.hypot(*self.base.data.qvel[:2]))
        if not self.injected and x>.20 and v>.10:
            self.fault=True
            self.injected=True
        if self.fault and v>.10 and speed<.035:
            self.stall_ticks+=1
            if self.stall_ticks>=20:
                gap=float(self.base.scan()[90])-.19
                self.cap=self.policy.get((int(speed<.30),int(gap<.45)),.15)
                self.fault=False
                self.recovered=True
                self.get_logger().info('Drive stall diagnosed; simulated restart; learned cap %.2f'%self.cap)
        self.base.step(max(-self.cap,min(self.cap,v)),w,0. if self.fault else 1.)
        if self.ticks%5:
            return
        x,y,yaw=map(float,self.base.data.qpos)
        stamp=self.get_clock().now().to_msg()
        qz,qw=math.sin(yaw/2),math.cos(yaw/2)
        tf=TransformStamped()
        tf.header.stamp=stamp
        tf.header.frame_id='odom'
        tf.child_frame_id='base_link'
        tf.transform.translation.x=x
        tf.transform.translation.y=y
        tf.transform.rotation.z=qz
        tf.transform.rotation.w=qw
        self.tf.sendTransform(tf)
        odom=Odometry()
        odom.header=tf.header
        odom.child_frame_id='base_link'
        odom.pose.pose.position.x=x
        odom.pose.pose.position.y=y
        odom.pose.pose.orientation.z=qz
        odom.pose.pose.orientation.w=qw
        vx,vy,spin=map(float,self.base.data.qvel)
        odom.twist.twist.linear.x=vx*math.cos(yaw)+vy*math.sin(yaw)
        odom.twist.twist.angular.z=spin
        self.odom_pub.publish(odom)
        scan=LaserScan()
        scan.header.stamp=stamp
        scan.header.frame_id='laser'
        scan.angle_min=-math.pi
        scan.angle_increment=2*math.pi/180
        scan.angle_max=scan.angle_min+179*scan.angle_increment
        scan.scan_time=.05
        scan.range_min=.05
        scan.range_max=9.
        scan.ranges=self.base.scan().astype('float32').tolist()
        self.scan_pub.publish(scan)
        d=DiagnosticStatus(name='continuous_base/drive',hardware_id='mujoco')
        d.level=DiagnosticStatus.WARN if self.fault else DiagnosticStatus.OK
        d.message='drive stalled' if self.fault else 'ready'
        d.values=[KeyValue(key='recovered',value=str(self.recovered)),KeyValue(key='impacts',value=str(self.base.total_impacts))]
        self.health.publish(DiagnosticArray(status=[d]))

def main():
    rclpy.init()
    node=Bridge()
    try:rclpy.spin(node)
    except KeyboardInterrupt:pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()

if __name__=='__main__': main()
