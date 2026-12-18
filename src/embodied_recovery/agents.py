"""Matched reactive and memory-based planning agents."""
from collections import deque

from .world import Observation, Position, neighbors


def shortest_action(observation: Observation, walls: set[Position]) -> str:
    """Plan optimistically over unknown cells, avoiding known walls."""
    if observation.position == observation.goal:
        return "interact"
    queue = deque([(observation.position, None)])
    visited = {observation.position}
    while queue:
        current, first = queue.popleft()
        for action, destination in neighbors(current):
            x, y = destination
            if not (0 <= x < observation.size and 0 <= y < observation.size):
                continue
            if destination in visited or destination in walls:
                continue
            next_action = first or action
            if destination == observation.goal:
                return next_action
            visited.add(destination)
            queue.append((destination, next_action))
    raise RuntimeError("No route to goal")


class ReactiveAgent:
    """Replans each step using only the current local observation."""

    def act(self, observation: Observation) -> str:
        return shortest_action(observation, set(observation.walls))


class MemoryAgent:
    """Accumulates observed obstacles and verifies state after every action."""

    def __init__(self):
        self.walls: set[Position] = set()

    def act(self, observation: Observation) -> str:
        self.walls.update(observation.walls)
        return shortest_action(observation, self.walls)
