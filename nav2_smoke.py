"""Launch real SLAM Toolbox and Nav2 servers and verify a simulated goal."""
import json
import os
import subprocess
import time
from pathlib import Path
import tempfile
import yaml
import rclpy
from rclpy.node import Node
from rclpy.action import ActionClient
from rclpy.qos import QoSProfile, DurabilityPolicy
from nav2_msgs.action import NavigateToPose
from nav_msgs.msg import OccupancyGrid, Odometry
from diagnostic_msgs.msg import DiagnosticArray
from ament_index_python.packages import get_package_share_directory
from action_msgs.msg import GoalStatus
from lifecycle_msgs.srv import GetState

class Monitor(Node):
    def __init__(self):
        super().__init__('navigation_smoke')
        self.map_cells=0
        self.pose=None
        self.recovered=False
        self.impacts=0
        qos=QoSProfile(depth=1,durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.create_subscription(OccupancyGrid,'map',self.map,qos)
        self.create_subscription(Odometry,'odom',self.odom,10)
        self.create_subscription(DiagnosticArray,'diagnostics',self.diagnostics,10)
        self.client=ActionClient(self,NavigateToPose,'navigate_to_pose')
        self.lifecycle=self.create_client(GetState,'bt_navigator/get_state')

    def map(self,msg): self.map_cells=sum(v>=0 for v in msg.data)
    def odom(self,msg): self.pose=[msg.pose.pose.position.x,msg.pose.pose.position.y]
    def diagnostics(self,msg):
        for status in msg.status:
            for pair in status.values:
                if pair.key=='recovered': self.recovered |= pair.value=='True'
                if pair.key=='impacts': self.impacts=int(pair.value)

def run():
    root=Path(__file__).resolve().parent
    with tempfile.TemporaryDirectory() as temp:
        directory=Path(temp)
        path=Path(get_package_share_directory('nav2_bringup'))/'params/nav2_params.yaml'
        params=yaml.safe_load(path.read_text())
        for node in ['local_costmap','global_costmap']:
            p=params[node][node]['ros__parameters']
            p['robot_radius']=.21
            p['robot_base_frame']='base_link'
        params['controller_server']['ros__parameters']['enable_stamped_cmd_vel']=False
        params['velocity_smoother']['ros__parameters']['enable_stamped_cmd_vel']=False
        params['behavior_server']['ros__parameters']['enable_stamped_cmd_vel']=False
        # The Jazzy collision monitor defaults to base_footprint. The planar
        # bridge publishes odom -> base_link -> laser.
        collision = params['collision_monitor']['ros__parameters']
        collision['base_frame_id'] = 'base_link'
        collision['enable_stamped_cmd_vel'] = False
        nav=directory/'nav.yaml'
        nav.write_text(yaml.safe_dump(params))
        slam_default=Path(get_package_share_directory('slam_toolbox'))/'config/mapper_params_online_async.yaml'
        slam=yaml.safe_load(slam_default.read_text())
        slam['slam_toolbox']['ros__parameters'].update(base_frame='base_link',odom_frame='odom',map_frame='map',
            scan_topic='/scan',minimum_travel_distance=.05,minimum_travel_heading=.05,map_update_interval=.5)
        slam_path=directory/'slam.yaml'
        slam_path.write_text(yaml.safe_dump(slam))
        commands=[['python3',str(root/'nav2_bridge.py')],
                  ['ros2','launch','slam_toolbox','online_async_launch.py','slam_params_file:='+str(slam_path),'use_sim_time:=false'],
                  ['ros2','launch','nav2_bringup','navigation_launch.py','params_file:='+str(nav),'use_sim_time:=false','autostart:=true','use_composition:=False']]
        processes=[]
        logs=[]
        rclpy.init()
        monitor=Monitor()
        try:
            for i,cmd in enumerate(commands):
                log=open(directory/f'node{i}.log','w+')
                logs.append(log)
                processes.append(subprocess.Popen(cmd,stdout=log,stderr=subprocess.STDOUT,start_new_session=True))
            deadline=time.monotonic()+70
            while time.monotonic()<deadline and (not monitor.map_cells or not monitor.client.server_is_ready()):
                rclpy.spin_once(monitor,timeout_sec=.2)
            assert monitor.map_cells>0,'No SLAM occupancy map'
            assert monitor.client.server_is_ready(),'Nav2 action server not ready'
            active=False
            while time.monotonic()<deadline and not active:
                if monitor.lifecycle.wait_for_service(timeout_sec=1.):
                    request=monitor.lifecycle.call_async(GetState.Request())
                    rclpy.spin_until_future_complete(monitor,request,timeout_sec=2.)
                    active=request.done() and request.result().current_state.label=='active'
                if not active:
                    rclpy.spin_once(monitor,timeout_sec=.2)
            assert active,'Nav2 navigator never became active'
            goal=NavigateToPose.Goal()
            goal.pose.header.frame_id='map'
            goal.pose.pose.position.x=1.3
            goal.pose.pose.orientation.w=1.
            future=monitor.client.send_goal_async(goal)
            rclpy.spin_until_future_complete(monitor,future,timeout_sec=15)
            handle=future.result()
            assert handle and handle.accepted,'Goal rejected'
            result=handle.get_result_async()
            rclpy.spin_until_future_complete(monitor,result,timeout_sec=90)
            assert result.done(),'Navigation timed out'
            status=result.result().status
            report={'map_known_cells':monitor.map_cells,'goal':[1.3,0.0],'final_odom':monitor.pose,
                'nav2_status':status,'recovered':monitor.recovered,'impacts':monitor.impacts}
            print(json.dumps(report),flush=True)
            assert status==GoalStatus.STATUS_SUCCEEDED and monitor.recovered,report
        except Exception:
            for i,log in enumerate(logs):
                log.flush();log.seek(0)
                print(f'Node {i}:\n'+log.read()[-5000:],flush=True)
            raise
        finally:
            import signal
            for p in processes:
                try:os.killpg(p.pid,signal.SIGINT)
                except ProcessLookupError:pass
            for p in processes:
                try:p.wait(timeout=10)
                except subprocess.TimeoutExpired:os.killpg(p.pid,signal.SIGKILL)
            for log in logs:log.close()
            monitor.destroy_node()
            rclpy.shutdown()

if __name__=='__main__':run()
