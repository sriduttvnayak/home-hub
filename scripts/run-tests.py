#!/usr/bin/env python3
"""Randomized unittest runner for fast, balanced verification on every code update.

Examples:
  python3 scripts/run-tests.py                # run 30 random tests (default fast check)
  python3 scripts/run-tests.py --fraction 0.5 # run 50% of all tests randomly
  python3 scripts/run-tests.py --all          # run 100% of tests in shuffled order
  python3 scripts/run-tests.py --seed 12345   # reproduce an exact random run
"""
from __future__ import annotations

import argparse
import random
import sys
import time
import unittest
from pathlib import Path
from typing import Dict, List

REPO_ROOT = Path(__file__).resolve().parents[1]
HUB_DIR = REPO_ROOT / "hub"
TESTS_DIR = REPO_ROOT / "tests"

if str(HUB_DIR) not in sys.path:
    sys.path.insert(0, str(HUB_DIR))


def _flatten(suite: unittest.TestSuite) -> List[unittest.TestCase]:
    cases: List[unittest.TestCase] = []
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            cases.extend(_flatten(item))
        else:
            cases.append(item)
    return cases


def _spread(cases: List[unittest.TestCase], rng: random.Random) -> List[unittest.TestCase]:
    """Order shuffled tests so any first N of them are drawn evenly from every test file."""
    by_file: Dict[str, List[unittest.TestCase]] = {}
    for case in cases:
        by_file.setdefault(type(case).__module__, []).append(case)
    ranked = []
    for group in by_file.values():
        start = rng.random()  # keeps every test equally likely to be picked
        ranked += [((i + start) / len(group), case) for i, case in enumerate(group)]
    return [case for _, case in sorted(ranked, key=lambda r: r[0])]


def main() -> int:
    parser = argparse.ArgumentParser(description="Run a randomized subset (or all) of Home Hub unit tests.")
    parser.add_argument("--sample", type=int, default=30, help="Number of random tests to run (default: 30)")
    parser.add_argument("--fraction", type=float, default=None, help="Fraction of tests to run, e.g. 0.5")
    parser.add_argument("--all", action="store_true", help="Run all discovered tests in shuffled order")
    parser.add_argument("--seed", type=int, default=None, help="Seed for reproducible shuffle")
    parser.add_argument("-v", "--verbose", action="store_true", help="Verbose output")
    args = parser.parse_args()

    seed = args.seed if args.seed is not None else random.SystemRandom().randint(1, 999_999)
    rng = random.Random(seed)

    loader = unittest.TestLoader()
    discovered = loader.discover(start_dir=str(TESTS_DIR), pattern="test_*.py")
    all_cases = _flatten(discovered)
    total = len(all_cases)
    if total == 0:
        print("No tests discovered.")
        return 1

    rng.shuffle(all_cases)
    if args.all:
        selected = all_cases
    elif args.fraction is not None:
        count = max(1, min(total, round(total * args.fraction)))
        selected = _spread(all_cases, rng)[:count]
    else:
        count = min(total, max(1, args.sample))
        selected = _spread(all_cases, rng)[:count]

    print(f"[run-tests] seed={seed} selected={len(selected)}/{total}")
    suite = unittest.TestSuite(selected)
    t0 = time.monotonic()
    result = unittest.TextTestRunner(verbosity=2 if args.verbose else 1).run(suite)
    dt = time.monotonic() - t0
    print(f"[run-tests] finished in {dt:.3f}s (reproduce with: --seed {seed})")
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    raise SystemExit(main())
