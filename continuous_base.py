"""Continuous planar differential-drive traction model with MuJoCo contacts."""
import math
import numpy as np
import mujoco

# All rectangles are (center x, center y, half width, half height).
ROOM = [(4,0,.08,3),(-4,0,.08,3),(0,3,4,.08),(0,-3,4,.08),
        (-1,1.4,.35,.6),(1.2,-1.4,.4,.45),(2.5,1.45,.35,.4)]
DT=.01
TRACK=.34

class Base:
    def __init__(self, friction=.45, mass=12., obstacles=ROOM):
        self.friction=friction
        self.mass=mass
        self.obstacles=obstacles
        blocks="".join(f'<geom name="wall{i}" type="box" pos="{x} {y} .25" size="{w} {h} .25"/>'
                       for i,(x,y,w,h) in enumerate(obstacles))
        xml=f'''<mujoco model="continuous differential drive">
        <option timestep="{DT}" gravity="0 0 0" integrator="implicitfast"/>
        <worldbody>{blocks}<body name="base" pos="0 0 .2">
        <joint name="x" type="slide" axis="1 0 0"/>
        <joint name="y" type="slide" axis="0 1 0"/>
        <joint name="yaw" type="hinge" axis="0 0 1"/>
        <geom name="chassis" type="cylinder" size=".19 .12" mass="{mass}" friction=".3 .01 .001"/>
        </body></worldbody></mujoco>'''
        self.model=mujoco.MjModel.from_xml_string(xml)
        self.data=mujoco.MjData(self.model)
        self.total_impacts=0
        self.contact=False
        self.wheels=np.zeros(2)

    def step(self,linear,angular,drive=1.):
        yaw=self.data.qpos[2]
        forward=np.array([math.cos(yaw),math.sin(yaw)])
        lateral=np.array([-forward[1],forward[0]])
        velocity=float(np.dot(self.data.qvel[:2],forward))
        spin=float(self.data.qvel[2])
        target=np.array([linear-angular*TRACK/2,linear+angular*TRACK/2])*drive
        self.wheels += np.clip(target-self.wheels,-2*DT,2*DT)
        actual=np.array([velocity-spin*TRACK/2,velocity+spin*TRACK/2])
        limit=self.mass*9.81*self.friction/2
        traction=np.clip(35*(self.wheels-actual),-limit,limit)
        side=np.clip(-40*np.dot(self.data.qvel[:2],lateral),-2*limit,2*limit)
        self.data.qfrc_applied[:2]=forward*sum(traction)+lateral*side
        self.data.qfrc_applied[2]=(traction[1]-traction[0])*TRACK/2
        mujoco.mj_step(self.model,self.data)
        contact=self.data.ncon>0
        if contact and not self.contact:
            self.total_impacts+=1
        self.contact=contact

    def scan(self, beams=180, max_range=9.):
        """Ray/rectangle intersections with the same obstacle geometry as MuJoCo."""
        angles=np.linspace(-math.pi,math.pi,beams,endpoint=False)+self.data.qpos[2]
        directions=np.column_stack((np.cos(angles),np.sin(angles)))
        origin=np.array(self.data.qpos[:2])
        ranges=np.full(beams,max_range)
        for x,y,w,h in self.obstacles:
            mins=np.array([x-w,y-h])
            maxs=np.array([x+w,y+h])
            with np.errstate(divide="ignore",invalid="ignore"):
                t1=(mins-origin)/directions
                t2=(maxs-origin)/directions
            near=np.max(np.minimum(t1,t2),axis=1)
            far=np.min(np.maximum(t1,t2),axis=1)
            valid=(far>=np.maximum(near,0))&(near>=0)
            ranges=np.where(valid,np.minimum(ranges,near),ranges)
        return ranges
