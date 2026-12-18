"""Grid navigation and object delivery with local sensing and action failures."""
from dataclasses import dataclass
from random import Random

Position = tuple[int, int]
MOVES = {"north": (0, -1), "east": (1, 0), "south": (0, 1), "west": (-1, 0)}


def neighbors(position: Position):
    x, y = position
    for action, (dx, dy) in MOVES.items():
        yield action, (x + dx, y + dy)


@dataclass(frozen=True)
class Observation:
    position: Position
    goal: Position
    walls: frozenset[Position]
    size: int
    carrying: bool
    last_result: str


class World:
    """A known job location, unknown map, and noisy movement actuator."""

    def __init__(self, seed: int, size: int = 9, slip: float = 0.12):
        if size < 5 or not 0 <= slip <= 1:
            raise ValueError("size must be >= 5 and slip must be between 0 and 1")
        self.size = size
        self.slip = slip
        self.position = (0, 0)
        self.pickup = (size - 2, size - 2)
        self.delivery = (1, size // 2)
        self.carrying = False
        self.done = False
        self.last_result = "start"
        self.failures = 0
        self.steps = 0
        layout = Random(seed)
        self.random = Random(seed + 1000003)
        # Preserve an outer route to guarantee that generated jobs are solvable.
        self.walls = {
            (x, y)
            for x in range(1, size - 1)
            for y in range(1, size - 1)
            if layout.random() < 0.32
        }
        self.walls.difference_update({self.pickup, self.delivery,
                                      (size - 2, size - 1), (0, size // 2)})

    def observe(self) -> Observation:
        visible = frozenset(p for _, p in neighbors(self.position) if p in self.walls)
        goal = self.delivery if self.carrying else self.pickup
        return Observation(self.position, goal, visible, self.size,
                           self.carrying, self.last_result)

    def step(self, action: str) -> None:
        if self.done:
            raise RuntimeError("episode already completed")
        self.steps += 1
        self.last_result = "ok"
        if action == "interact":
            if self.position == self.pickup and not self.carrying:
                self.carrying = True
            elif self.position == self.delivery and self.carrying:
                self.done = True
            else:
                self.last_result = "invalid_interaction"
        elif action in MOVES:
            destination = dict(neighbors(self.position))[action]
            x, y = destination
            if not (0 <= x < self.size and 0 <= y < self.size) or destination in self.walls:
                self.last_result = "blocked"
            elif self.random.random() < self.slip:
                self.last_result = "slip"
            else:
                self.position = destination
        else:
            raise ValueError(f"unknown action: {action}")
        if self.last_result != "ok":
            self.failures += 1
