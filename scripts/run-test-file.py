#!/usr/bin/env python3
"""Run one test file by module name, e.g. `run-test-file.py test_routine`. Used by test-mac.sh.

macOS ships Python 3.9, while the hub runs 3.12: this fills the two gaps the tests run into.
"""
import asyncio
import asyncio.locks
import contextlib
import sys
import unittest

if sys.version_info < (3, 10):
    _init = asyncio.locks.Lock.__init__

    def _lock_init(self, *args, **kwargs):  # 3.9 ties a new Lock to an event loop, which may not exist yet
        try:
            _init(self, *args, **kwargs)
        except RuntimeError:
            asyncio.set_event_loop(asyncio.new_event_loop())
            _init(self, *args, **kwargs)

    @contextlib.contextmanager
    def _assert_no_logs(self, logger=None, level=None):
        try:
            with self.assertLogs(logger, level) as caught:
                yield
        except AssertionError as err:
            if "no logs" in str(err):
                return
            raise
        self.fail(f"unexpected logs: {caught.output}")

    asyncio.locks.Lock.__init__ = _lock_init
    unittest.TestCase.assertNoLogs = _assert_no_logs

unittest.main(module=None, argv=["run-test-file"] + sys.argv[1:])
