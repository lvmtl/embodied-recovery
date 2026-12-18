"""Command-line interface for the benchmark."""
import argparse
import json
from pathlib import Path
from .benchmark import evaluate


def main():
    parser = argparse.ArgumentParser(description="Compare embodied-agent recovery policies")
    parser.add_argument("--episodes", type=int, default=100)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--budget", type=int, default=100)
    parser.add_argument("--size", type=int, default=9)
    parser.add_argument("--slip", type=float, default=0.12)
    parser.add_argument("--output", type=Path, help="Optional full JSON experiment report")
    args = parser.parse_args()
    try:
        report = evaluate(args.episodes, args.seed, args.budget, args.size, args.slip)
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps(report["summary"], indent=2))
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
