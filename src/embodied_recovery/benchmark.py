"""Paired, seeded experiments with compact machine-readable metrics."""
from dataclasses import asdict, dataclass
from statistics import mean

from .agents import MemoryAgent, ReactiveAgent
from .world import World

AGENTS = {"reactive": ReactiveAgent, "memory": MemoryAgent}


@dataclass(frozen=True)
class Episode:
    seed: int
    agent: str
    success: bool
    steps: int
    action_failures: int


def run_episode(agent: str, seed: int, budget: int, size: int, slip: float) -> Episode:
    world = World(seed, size, slip)
    policy = AGENTS[agent]()
    while not world.done and world.steps < budget:
        world.step(policy.act(world.observe()))
    return Episode(seed, agent, world.done, world.steps, world.failures)


def evaluate(episodes: int, seed: int, budget: int, size: int, slip: float) -> dict:
    if episodes < 1 or budget < 1:
        raise ValueError("episodes and budget must be positive")
    runs = [
        run_episode(agent, current_seed, budget, size, slip)
        for current_seed in range(seed, seed + episodes)
        for agent in AGENTS
    ]
    summary = {}
    for agent in AGENTS:
        selected = [run for run in runs if run.agent == agent]
        successes = [run for run in selected if run.success]
        summary[agent] = {
            "success_rate": mean(run.success for run in selected),
            "mean_steps": mean(run.steps for run in selected),
            "mean_successful_steps": mean(run.steps for run in successes) if successes else None,
            "mean_action_failures": mean(run.action_failures for run in selected),
        }
    return {
        "config": {"episodes": episodes, "seed": seed, "budget": budget,
                   "size": size, "slip": slip},
        "summary": summary,
        "episodes": [asdict(run) for run in runs],
    }
