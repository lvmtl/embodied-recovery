# Embodied Recovery · 机器人空间记忆实验

[English](README.md) · [逐轮实验数据](results/example.json) · [自动化测试](https://github.com/lvmtl/embodied-recovery/actions)

**[在线体验动态避障实验 ↗](https://lvmtl.github.io/embodied-recovery/)** · v0.9 · 免安装

### [五策略故障恢复实验](https://lvmtl.github.io/embodied-recovery/?fault=1)

点「单步」三次，在第 3 步出发前查看首次故障。继续单步观察处理和复检，或点「开始」完成实验。默认演示在第 3、8、13 步前依次注入三项故障，仅 E 启用自动恢复。可切换为全员启用或全员等待，保持相同种子做对照。普通入口默认不注入。

| 注入条件 | 自检观测 | 处置 |
| --- | --- | --- |
| 测距断流 | 缺少读数，区别于空数组 | 切换备用测距 |
| 定位漂移 | 与停靠标记相差 40 cm，阈值 10 cm | 校准偏移 |
| 驱动掉线 | 驱动未就绪 | 重启，下一次实际行驶限速 1.25 m/s |
| 双路测距失效 | 切换后仍无读数 | 第六次检查失败时安全停机 |

[自检模块](faults.js)在移动前模拟设备信号。诊断只接收读数，修复后需重新采样验证。短时故障持续四个检查周期，主动处理通常第二次检查就绪，等待则第五次自然恢复。所有未送达的机器人就绪后同步继续，暂停期间不推进地图、打滑抽样或模型调用。若提前结束，后续故障不会触发。

批量评测 CSV 分别记录故障、主动修复、自然恢复、停机、就绪前自检次数和诊断序列。JSON 的 incidents 保留首次证据、处置和复检读数。自检次数不计入直行秒数。三项合计 6 次和 15 次的差异由模拟故障时长与复检规则决定，不能据此推断真实硬件可靠性或导航算法优劣。

### [五策略在线对比 · 物理反馈纠错](https://lvmtl.github.io/embodied-recovery/?compare=5)

点击「开始」，对照 C 和 E 的冲量、碰撞段和直行时间。E 复用 C 的自适应记忆和路径规划，仅根据已完成动作的观测更新下一段速度。它不读取前方隐藏障碍或地面摩擦系数。

- 撞击后降速 1 m/s，打滑或越过格心超过 10 cm 后降速 0.5 m/s，越位超过 6.5 cm 且不超过 10 cm 时降速 0.25 m/s。
- 连续三段无撞击、无打滑且越位小于 3.5 cm 后提速 0.25 m/s。速度下限 1 m/s，上限为用户设定值。每轮重新初始化。
- 这是规则控制器。打滑由共享随机抽样决定，速度不会改变抽样或格点路线。时间只计直行，碰撞可能发生在第一次反馈之前。JSON 中的 feedback 保存速度、观测和原因，CSV 记录调速次数。
- 复现示例：经典模式，种子 0，100 轮，变化间隔 5 步，打滑 10%，记忆 24 格，μ = 0.35，速度 3 m/s。C 与 E 送达率均为 99%，平均碰撞段为 8.06 和 0，直行时间为 34.50 和 35.21 秒。仅代表这些仿真条件。

### [直接打开四策略三维对照](https://lvmtl.github.io/embodied-recovery/?compare=4)

点击「开始」，拖动场景旋转视角，点「跟随机器人」近看取送件，点「全景」复位。四台机器人在各自独立的 9 × 9 米同布局仓库中运行。切换「2D 地图」会保留进度。经典与实时模式下可以点地面或箱体增删障碍。

[差速轮底盘](robot.js)先原地转向，再前进一米。仿真器检查移动途中车体与箱体是否碰撞，在传感器高度探测四个相邻方向。JSON 每帧包含三维位置、航向和左右轮转角，角度单位为弧度。该模型假设平地、理想转向与离散打滑，轮角和转向使用运动学近似，未建模悬挂与轮胎形变。

### [打开碰撞演示](https://lvmtl.github.io/embodied-recovery/?impact=1)

[物理层](physics.js)采用 [cannon-es 0.20.0](CANNON-LICENSE.txt)，每秒求解 120 次。将每段一米直行映射到局部车道，放入地面、锁定转动的球形底盘（空载 12 kg、载货 16 kg）和制动范围内的前方箱体或边界。相同条件复用求解结果。行驶 0.72 米后滑行，控制器随后主动纠偏。停车误差小于 6 毫米时对齐格心，各策略继续按相同的格点规则决策。

保持目标速度 3 m/s，将摩擦系数从 0.15 调到 0.80，点「单步」对比撞击峰值与行驶时间。JSON 保存位移采样及每个子步的地面摩擦力绝对值、碰撞法向力（N）。CSV 提供累计冲量（N·s）、碰撞段数、撞击峰值和直线行驶秒数。峰值受求解步长和接触模型影响，仅用于仿真对比。网页随附 [Three.js r160](THREE-LICENSE.txt)，不支持 WebGL 时自动切换到二维地图。

点「开始」或「单步」，在虚线前方添加障碍，看机器人何时改道。再次点击可移除障碍。拖动时间轴回放，在历史步骤改图会替换后续轨迹。可将完整轨迹导出为 JSON。

「批量评测」在同一批地图上对比反应式、静态记忆、自适应记忆和物理纠错四种策略，可选 50、100 或 500 轮，导出逐轮 CSV。批量实验只使用自动环境变化，平均步数包含超时轮次。

自适应策略会删除重新观察到的空地记录，按最近观测时间保留障碍，找不到路时逐条撤销旧记录。四个策略都会重新规划。新观测使预计的下一步改变方向时计一次改道。网页使用独立的随机地图和按时间步共享的打滑抽样，下方 Python 静态基准的种子与网页分别复现。

在仓库根目录运行 `python3 -m http.server 8000`，访问 [localhost:8000](http://localhost:8000) 即可本地体验。用 Node.js 22 及以上版本运行 `node --test simulation.test.mjs` 可测试网页仿真引擎。

### 四策略同图对比

- **免密钥回放**：点「体验五策略对比」和「开始」，或进入「批量评测」运行 5 轮。种子 3–7 共记录了本机 Ollama 上 DeepSeek R1 1.5B 的 31 次选路。回放逐条匹配[已记录的提示词和选择](decisions.json)，不会调用模型。安装该模型后可用 `node record.mjs` 重新生成记录，输出可能因运行环境而异。
- **实时推理**：选择「五策略 · 实时 LLM」，填写支持浏览器跨域的完整 HTTPS Chat Completions 地址、模型 ID 和可选临时密钥。仅使用可信接口。请求由浏览器直接发到指定地址，密钥仅保留在页面内存中，不写入导出。建议先测 1 轮，每轮最多 100 次选路，重试可能额外计费。
- **本地运行**：启动 Ollama 并安装 `deepseek-r1:1.5b`，在项目目录执行 `python3 -m http.server 8000 --bind 127.0.0.1`，打开 [本地页面](http://127.0.0.1:8000)，进入实时模式点「本机 Ollama」。公网网页访问本机服务可能受跨域或浏览器权限限制。

D 使用自适应障碍记忆。出发、目标切换或路线失效时，广度优先搜索为每个可行方向生成候选，模型根据起终点、方向、预计步数和重访格数选择路线。单一路线直接执行，模型返回无效时暂停。自动测试使用真实记录和模拟响应。经典模式保留原有三策略评测。

## Python 静态基准

**机器人记住走过的路上有哪些墙，能多送达多少次？** 在同一批网格地图上对比两种策略，再接入自己的算法。只需 Python 3.10 及以上版本，普通 CPU 即可运行，运行时仅用标准库。

## 为什么会原地绕圈？

在种子为 1 的地图上，关闭随机移动失败后，两个智能体都顺利取到了包裹。下面是送货途中连续五次的位置记录。

```text
只看当前观测    (6,4) → (6,3) → (6,4) → (6,3) → (6,4)    第 100 步超时
记住所见的墙    (6,4) → (6,3) → (6,2) → (5,2) → (4,2)    第 39 步送达
```

两个智能体都知道自己的位置和当前目标，只能看见上下左右相邻的墙。每走一步，它们都用广度优先搜索重新规划，假设未知格子可以通行。一堵墙离开视野后，第一种策略会忘记它，刚发现走不通的路线又成了候选。第二种策略在本轮内保留见过的墙，因此能绕开障碍。

## 复现这次送货

```bash
git clone https://github.com/lvmtl/embodied-recovery.git
cd embodied-recovery
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e .
embodied-recovery --seed 1 --episodes 1 --slip 0
```

使用 Windows PowerShell 时，创建和激活环境的两条命令分别换成 `py -m venv .venv` 和 `.venv\Scripts\Activate.ps1`。命令行输出汇总指标，查看 `mean_steps`，应分别得到 100 和 39。上方的位置片段取自仿真过程。

## 对照实验：如果每一步都能走稳呢？

```bash
embodied-recovery --output results/run.json
embodied-recovery --slip 0 --output results/no-slip.json
```

两次实验都使用种子 0–99，地图大小为 9×9，每轮最多执行 100 次动作。打滑时智能体停在原地。地图外圈保持畅通，保证目标可达。

| 打滑概率 | 反应式策略送达次数 | 记忆策略送达次数 | 平均步数（反应式 / 记忆） |
|---|---:|---:|---:|
| 12%（默认） | 13/100 | 100/100 | 91.00 / 38.62 |
| 0% | 13/100 | 100/100 | 90.55 / 34.26 |

关闭打滑后，成功率差距依然存在。这个实验衡量的是静态网格中的障碍物记忆。两个策略都逐步重规划，均未显式诊断失败原因。结果仅适用于当前地图生成方式、固定起终点和规划器。

平均步数包含超时任务，每次超时计 100 步。`mean_successful_steps` 只统计成功轮次，两种策略对应的地图集合不同。JSON 文件记录配置、汇总和逐轮结果，可按种子配对查看。两条路线不同，遇到打滑的位置也可能不同。

## 试试只记住最近两次观测

安装后运行下方 Python 代码，即可在当前进程中加入第三种策略，和两种基线一起评测。

```python
from embodied_recovery.agents import shortest_action
from embodied_recovery.benchmark import AGENTS, evaluate

class TwoViews:
    def __init__(self):
        self.previous = frozenset()

    def act(self, observation):
        walls = self.previous | observation.walls
        self.previous = observation.walls
        return shortest_action(observation, set(walls))

AGENTS["two_views"] = TwoViews
report = evaluate(episodes=100, seed=0, budget=100, size=9, slip=0.12)
for name, metrics in report["summary"].items():
    print(name, format(metrics["success_rate"], ".0%"))
```

预期输出为 `reactive 13%`、`memory 100%` 和 `two_views 41%`。可以改变记忆窗口大小，再换一批种子验证。

每轮都会重新创建策略实例。`act` 可返回 `north`、`east`、`south`、`west`，或在目标位置返回 `interact` 完成取件或送达。可查阅[观测与动作定义](src/embodied_recovery/world.py)、[策略实现](src/embodied_recovery/agents.py)和[指标计算](src/embodied_recovery/benchmark.py)。

修改后运行 `python -m unittest discover -s tests -v` 检查结果。项目采用 [MIT 许可证](LICENSE)。
