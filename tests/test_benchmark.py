import unittest

from embodied_recovery.agents import MemoryAgent, ReactiveAgent
from embodied_recovery.benchmark import evaluate, run_episode
from embodied_recovery.world import World


class BenchmarkTests(unittest.TestCase):
    def test_delivery(self):
        world = World(0, size=5, slip=0)
        world.walls.clear()
        for action in ["east"] * 3 + ["south"] * 3 + ["interact"] + ["west"] * 2 + ["north", "interact"]:
            world.step(action)
        self.assertTrue(world.done)

    def test_slip_does_not_change_position(self):
        world = World(0, slip=1)
        world.step("east")
        self.assertEqual(world.position, (0, 0))
        self.assertEqual(world.observe().last_result, "slip")

    def test_memory_retains_walls(self):
        world = World(0, slip=0)
        world.walls = {(1, 1)}
        world.step("east")
        agent = MemoryAgent()
        agent.act(world.observe())
        world.step("east")
        agent.act(world.observe())
        self.assertIn((1, 1), agent.walls)
        self.assertNotIn((1, 1), world.observe().walls)

    def test_repeatability(self):
        self.assertEqual(evaluate(5, 10, 100, 9, .12), evaluate(5, 10, 100, 9, .12))

    def test_budget(self):
        self.assertEqual(run_episode("memory", 1, 1, 9, 0).steps, 1)

    def test_memory_solves_generated_worlds(self):
        for seed in range(30):
            self.assertTrue(run_episode("memory", seed, 200, 9, 0).success)


if __name__ == "__main__":
    unittest.main()
