import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import status


class DeploymentStatusTests(unittest.TestCase):
    def test_events_match_the_activated_release(self):
        sha = '1' * 40
        with tempfile.TemporaryDirectory() as scratch:
            current = Path(scratch) / sha
            current.mkdir()
            (current / 'RELEASE').write_text('SOURCE_SHA=' + sha)
            os.utime(current, (100, 100))
            def event(outcome, commit=sha, at=101):
                return dict(outcome=outcome, commit=commit, at=status.timestamp(at), ciAttempt=None)
            for outcome in ('SUCCEEDED', 'ROLLED_BACK'):
                e = event(outcome)
                first = status.collect(current, e, None, {})
                self.assertEqual(first['lastDeployment'], e)
                self.assertEqual(first['deployedAt'], status.timestamp(100))
                next_snapshot = status.collect(current, None, {'candidate': '3'*40}, first)
                self.assertEqual(next_snapshot['lastDeployment'], e)
                self.assertEqual(next_snapshot['pendingCommit'], '3'*40)
            for e in [event('SUCCEEDED', at=50), event('ROLLED_BACK', commit='2'*40)]:
                self.assertIsNone(status.collect(current, e, None, {})['lastDeployment'])
            failed = event('FAILED', commit='2'*40)
            self.assertEqual(status.collect(current, failed, None, {})['lastDeployment'], failed)

    def test_read_verified_rollback_from_journal(self):
        row = '{"MESSAGE":"Rollback verified: %s","__REALTIME_TIMESTAMP":"101000000"}' % ('2'*40)
        with patch('status.subprocess.check_output', return_value=row):
            self.assertEqual(status.latest_event()['outcome'], 'ROLLED_BACK')
