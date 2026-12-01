import json
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

import release
import stage


class CanaryTests(unittest.TestCase):
    def test_preview_checks_and_archives_the_same_container(self):
        with tempfile.TemporaryDirectory() as scratch, ExitStack() as stack:
            rel = Path(scratch)
            (rel / '.env').write_text('WEB_IMAGE=web@digest')
            mocks = {name: stack.enter_context(patch.object(release, name)) for name in
                     ('clear_preview', 'up', 'api_check', 'command', 'webcheck', 'archive_assets')}
            release.canary(rel)
            launch = mocks['command'].call_args.args
            container = launch[launch.index('--name') + 1]
            mocks['webcheck'].assert_called_once_with('http://127.0.0.1:18083', rel)
            mocks['archive_assets'].assert_called_once_with(container)


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        root = Path(self.stack.enter_context(tempfile.TemporaryDirectory()))
        self.old = root / 'releases' / ('1' * 40)
        self.new = root / 'releases' / ('2' * 40)
        for path in (self.old, self.new):
            path.mkdir(parents=True)
            (path / 'RELEASE').write_text('SOURCE_SHA=' + path.name)
        for name, value in [('ROOT', root), ('PENDING', root/'pending'), ('FAILED', root/'failed')]:
            self.stack.enter_context(patch.object(release, name, value))
        for name in ('canary', 'configs', 'webcheck', 'stable', 'activate', 'clear_preview', 'head'):
            setattr(self, name, self.stack.enter_context(patch.object(release, name)))
        self.head.return_value = self.new.name

    def test_success_promotes_only_after_public_checks(self):
        def check(*_):
            self.activate.assert_not_called()
            if self.webcheck.call_count == 2:
                self.clear_preview.assert_called_once_with(self.new)
        self.webcheck.side_effect = check
        release.rollout(self.old, self.new, '64/1')
        self.activate.assert_called_once_with(self.new)
        self.stable.assert_called_once_with(self.new)
        self.assertFalse(release.PENDING.exists())

    def test_canary_failure_keeps_previous_release_and_suppresses_retries(self):
        self.canary.side_effect = RuntimeError('health failed')
        with self.assertRaisesRegex(RuntimeError, 'health failed'):
            release.rollout(self.old, self.new, '64/1')
        self.stable.assert_called_once_with(self.old)
        self.activate.assert_called_once_with(self.old)
        self.assertEqual(json.loads(release.FAILED.read_text())['attempt'], '64/1')

    def test_preview_waits_for_public_nginx_to_serve_the_new_bundle(self):
        self.webcheck.side_effect = [RuntimeError('wrong frontend'), None, None]
        with patch('release.time.sleep'):
            release.rollout(self.old, self.new, '64/1')
        self.activate.assert_called_once_with(self.new)
        self.assertEqual(self.webcheck.call_count, 3)

    def test_final_public_failure_restores_and_verifies_old_release(self):
        self.webcheck.side_effect = [None, RuntimeError('frontend mismatch'), None]
        with patch.object(release, 'retry', lambda check, _: check()):
            with self.assertRaisesRegex(RuntimeError, 'frontend mismatch'):
                release.rollout(self.old, self.new, '64/1')
        self.assertEqual([c.args[0] for c in self.stable.call_args_list], [self.new, self.old])
        self.webcheck.assert_called_with(release.ORIGIN, self.old)
        self.activate.assert_called_once_with(self.old)
        self.assertFalse(release.PENDING.exists())

    def test_interrupted_rollback_retried_before_checking_main(self):
        self.stable.side_effect = RuntimeError('docker unavailable')
        with self.assertRaises(RuntimeError):
            release.rollout(self.old, self.new, '64/1')
        self.assertTrue(release.PENDING.exists())
        self.stable.side_effect = None
        release.recover()
        self.activate.assert_called_once_with(self.old)
        self.assertFalse(release.PENDING.exists())

    def test_newer_main_during_canary_cannot_be_overwritten(self):
        self.head.return_value = '3' * 40
        with self.assertRaisesRegex(RuntimeError, 'advanced'):
            release.rollout(self.old, self.new, '64/1')
        self.activate.assert_called_once_with(self.old)

    def test_only_successful_push_with_published_arm_images(self):
        run = dict(head_sha=self.new.name, head_branch='main', event='push', id=64, run_attempt=1,
                   head_repository={'full_name': 'satyendrafantasia/nirvana_application'},
                   status='completed', conclusion='success')
        jobs = {'jobs': [dict(name=n, conclusion='success') for n in
                         ('Build and smoke-test (arm64)', 'Publish and verify multi-platform images')]}
        with patch.object(release, 'github', side_effect=[{'workflow_runs':[run]}, jobs]):
            self.assertEqual(release.passed(self.new.name), '64/1')
        with patch.object(release, 'github', side_effect=[{'workflow_runs':[run]}, {'jobs': []}]):
            with self.assertRaises(RuntimeError):
                release.passed(self.new.name)
        for change in ({'event':'pull_request'}, {'conclusion':'failure'}, {'status':'in_progress'}):
            with patch.object(release, 'github', return_value={'workflow_runs':[dict(run, **change)]}):
                self.assertIsNone(release.passed(self.new.name))

    def test_migration_policy(self):
        for migration in (Path(__file__).resolve().parents[2] / 'src/main/resources/db/migration').glob('V*__*.sql'):
            if int(migration.name.split('__')[0][1:]) > 100:
                self.assertTrue(stage.compatible(migration), f'Document rollback compatibility in {migration.name}')


if __name__ == '__main__':
    unittest.main()
