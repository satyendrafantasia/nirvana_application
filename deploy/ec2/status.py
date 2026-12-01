"""Export only verified release metadata for the admin API. Runs on the EC2 host."""
import json
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from release import ROOT, PENDING, revision, write

DIRECTORY = Path('/var/lib/nirvana-deployment-status')
SHA = r'[0-9a-f]{40}'
EVENT = rf'(Production verified|Rollback verified|Deployment staging failed): ({SHA})(?: CI ([0-9]+/[0-9]+))?'
OUTCOMES = {'Production verified': 'SUCCEEDED', 'Rollback verified': 'ROLLED_BACK', 'Deployment staging failed': 'FAILED'}


def timestamp(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc).isoformat()


def latest_event():
    data = subprocess.check_output([
        'journalctl', '-u', 'nirvana-deploy.service', '--no-pager', '-o', 'json', '-n', '1',
        '--grep', 'Production verified:|Rollback verified:|Deployment staging failed:'
    ], text=True).strip()
    if not data:
        return None
    entry = json.loads(data)
    match = re.fullmatch(EVENT, entry['MESSAGE'])
    if match:
        label, commit, run = match.groups()
        return {'outcome': OUTCOMES[label], 'commit': commit, 'ciAttempt': run,
                'at': timestamp(int(entry['__REALTIME_TIMESTAMP']) / 1_000_000)}
    return None


def collect(current, event, pending, prior):
    link = current.lstat()
    live = revision(current.resolve(strict=True))
    activated = timestamp(link.st_mtime)
    same_release = prior.get('liveCommit') == live and prior.get('deployedAt') == activated
    last = prior.get('lastDeployment') if same_release else None
    if event and datetime.fromisoformat(event['at']).timestamp() >= link.st_mtime - 0.001:
        if event['outcome'] == 'FAILED' or event['commit'] == live:
            last = event
    in_progress = None
    if pending:
        candidate = pending['candidate']
        if re.fullmatch(SHA, candidate):
            in_progress = candidate
    return {'liveCommit': live, 'deployedAt': activated, 'lastDeployment': last,
            'pendingCommit': in_progress, 'observedAt': datetime.now(timezone.utc).isoformat()}


def main():
    path = DIRECTORY / 'status.json'
    prior = json.loads(path.read_text()) if path.exists() else {}
    try:
        pending = json.loads(PENDING.read_text())
    except FileNotFoundError:
        pending = None
    snapshot = collect(ROOT / 'current', latest_event(), pending, prior)
    write(path, json.dumps(snapshot).encode(), mode=0o644)


if __name__ == '__main__':
    main()
