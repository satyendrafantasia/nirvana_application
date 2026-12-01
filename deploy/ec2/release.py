"""EC2 pull-based continuous delivery. Run through nirvana-deploy.service."""
import json
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.request import Request, urlopen

import stage

ROOT = stage.ROOT
STATE = Path('/var/lib/nirvana-deploy')
ORIGIN = stage.ORIGIN
GITHUB = 'https://api.github.com/repos/satyendrafantasia/nirvana_application'
ARCHIVE = Path('/var/www/nirvana-release-4a1aacd/assets')
SITES = ('nirvana-domain', 'nirvana-ip')
PREVIEW = 'nirvana-auto-preview'
PENDING = STATE / 'pending.json'
FAILED = STATE / 'failed.json'


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def fetch(url):
    req = Request(url, headers={'User-Agent': 'nirvana-ec2-release', 'Cache-Control': 'no-cache'})
    with urlopen(req, timeout=15) as response:
        return response.read()


def github(path):
    return json.loads(fetch(GITHUB + path))


def head():
    sha = github('/branches/main')['commit']['sha']
    require(re.fullmatch('[0-9a-f]{40}', sha), 'Invalid main revision')
    return sha


def passed(sha):
    runs = github('/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=' + sha)['workflow_runs']
    matches = [r for r in runs if r['head_sha'] == sha and r['head_branch'] == 'main'
               and r['event'] == 'push' and r['head_repository']['full_name'] == 'satyendrafantasia/nirvana_application']
    if not matches:
        return None
    run = max(matches, key=lambda r: r['id'])
    if run['status'] != 'completed' or run['conclusion'] != 'success':
        return None
    jobs = github(f"/actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs?per_page=100")['jobs']
    names = {job['name'] for job in jobs if job['conclusion'] == 'success'}
    require({'Build and smoke-test (arm64)', 'Publish and verify multi-platform images'} <= names,
            'CI did not publish the tested ARM64 images')
    return f"{run['id']}/{run['run_attempt']}"


def write(path, data, mode=0o600):
    tmp = path.with_name('.' + path.name + '.tmp')
    tmp.write_bytes(data)
    tmp.chmod(mode)
    os.replace(tmp, path)


def note(path, value):
    write(path, json.dumps(value).encode())


def command(*args):
    subprocess.run(args, check=True)


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def compose(rel, *args):
    command('docker', 'compose', '--project-directory', rel, '-p', 'nirvana-production',
            '-f', rel / 'compose.yaml', '--profile', 'canary', *args)


def up(rel, *services):
    compose(rel, 'up', '-d', '--no-deps', '--no-build', '--pull', 'never', *services)


def revision(rel):
    values = dict(line.split('=', 1) for line in (rel / 'RELEASE').read_text().splitlines() if '=' in line)
    sha = values['SOURCE_SHA']
    require(re.fullmatch('[0-9a-f]{40}', sha) and rel.name in (sha, sha[:7]), 'Invalid release metadata')
    return sha


def webcheck(base, rel):
    entry = (rel / 'expected-entry').read_text().strip()
    require(re.fullmatch(r'/assets/[A-Za-z0-9._-]+\.js', entry), 'Invalid web entry')
    require(entry in fetch(base + '/packages').decode(), 'Wrong frontend served at ' + base)
    bundle = fetch(base + entry)
    require(len(bundle) > 1000 and not bundle.lstrip().startswith(b'<'), 'Missing frontend bundle')
    require(isinstance(json.loads(fetch(base + '/api/packages/catalog')), list), 'Package catalogue failed')


def retry(check, seconds):
    end = time.monotonic() + seconds
    while True:
        try:
            check()
            return
        except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError):
            if time.monotonic() >= end:
                raise
            time.sleep(2)


def service_check(service, rel):
    revision_label = '{{index .Config.Labels "org.opencontainers.image.revision"}}'
    fmt = revision_label + ' {{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{else}}running{{end}}'
    fields = output('docker', 'inspect', '--format', fmt, f'nirvana-production-{service}-1').split()
    require(fields in ([revision(rel), 'true', 'healthy'], [revision(rel), 'true', 'running']),
            f'{service} failed revision or health check')


def api_check(rel, preview):
    service, port = ('canary', 18080) if preview else ('api', 8080)
    def check():
        service_check(service, rel)
        require(json.loads(fetch(f'http://127.0.0.1:{port}/management/health'))['status'] == 'UP',
                'API health check failed')
    retry(check, 180)


def configs(rel, preview):
    for name in SITES:
        live = Path('/etc/nginx/sites-available') / name
        previous = (rel / (name + '.original')).read_bytes()
        config = previous
        if preview:
            for src, dst, count in ((18088, 18083, 2), (8080, 18080, 1)):
                pattern = f'proxy_pass http://127.0.0.1:{src};'.encode()
                require(config.count(pattern) == count, 'Unexpected nginx routing in ' + name)
                config = config.replace(pattern, f'proxy_pass http://127.0.0.1:{dst};'.encode())
        write(live, config, 0o644)
    command('nginx', '-t')
    command('systemctl', 'reload', 'nginx')


def archive_assets(container):
    require(ARCHIVE.is_dir(), 'Previous asset archive is missing')
    with tempfile.TemporaryDirectory(dir=ARCHIVE.parent) as scratch:
        files = Path(scratch) / 'assets'
        command('docker', 'cp', container + ':/usr/share/nginx/html/assets', files)
        for asset in files.iterdir():
            if not re.fullmatch(r'[A-Za-z0-9._-]+-[A-Za-z0-9_-]{8}\.(js|css|woff2?|webp|png|svg|jpe?g|avif)', asset.name):
                continue
            require(asset.is_file() and not asset.is_symlink(), 'Unexpected public asset type')
            dest = ARCHIVE / asset.name
            if dest.exists():
                require(dest.read_bytes() == asset.read_bytes(), 'Conflicting previous asset name')
            else:
                asset.chmod(0o644)
                os.link(asset, dest)


def clear_preview(rel):
    compose(rel, 'stop', 'canary')
    if output('docker', 'ps', '-aq', '--filter', 'name=^/' + PREVIEW + '$'):
        command('docker', 'rm', '-f', PREVIEW)


def canary(rel):
    clear_preview(rel)
    up(rel, 'canary')
    api_check(rel, True)
    env = dict(line.split('=', 1) for line in (rel / '.env').read_text().splitlines())
    command('docker', 'run', '-d', '--name', PREVIEW, '--pull', 'never', '--network', 'host',
            '-e', 'API_UPSTREAM=127.0.0.1:18080', '-v',
            str(rel / 'web-preview.conf.template') + ':/etc/nginx/templates/default.conf.template:ro',
            env['WEB_IMAGE'])
    retry(lambda: webcheck('http://127.0.0.1:18083', rel), 30)
    archive_assets(PREVIEW)


def stable(rel):
    up(rel, 'api', 'web', 'backup')
    api_check(rel, False)
    for service in ('web', 'backup'):
        retry(lambda: service_check(service, rel), 60)
    webcheck('http://127.0.0.1:18088', rel)


def activate(rel):
    tmp = ROOT / '.next-auto'
    tmp.unlink(missing_ok=True)
    tmp.symlink_to(rel)
    os.replace(tmp, ROOT / 'current')


def restore(previous, candidate):
    stable(previous)
    configs(candidate, False)
    retry(lambda: webcheck(ORIGIN, previous), 30)
    activate(previous)
    print('Rollback verified:', revision(previous), flush=True)


def rollout(previous, candidate, attempt):
    # The journal precedes any traffic change and survives a restart or a killed unit.
    record = {'previous': previous.name, 'candidate': candidate.name, 'attempt': attempt}
    note(PENDING, record)
    try:
        canary(candidate)
        require(head() == revision(candidate), 'main advanced during staging')
        configs(candidate, True)
        # nginx reload returns before the old workers finish draining.
        retry(lambda: webcheck(ORIGIN, candidate), 30)
        stable(candidate)
        configs(candidate, False)
        # A draining nginx worker can still use the canary. Verify HTTPS with that upstream stopped.
        clear_preview(candidate)
        retry(lambda: webcheck(ORIGIN, candidate), 30)
        activate(candidate)
    except BaseException:
        note(FAILED, record)
        restore(previous, candidate)
        clear_preview(candidate)
        PENDING.unlink()
        raise
    PENDING.unlink()
    print('Production verified:', revision(candidate), 'CI', attempt, flush=True)


def recover():
    record = json.loads(PENDING.read_text())
    releases = ROOT / 'releases'
    previous, candidate = (releases / record[k] for k in ('previous', 'candidate'))
    require(all(p.resolve().parent == releases for p in (previous, candidate)), 'Invalid release journal')
    note(FAILED, record)
    restore(previous, candidate)
    clear_preview(candidate)
    PENDING.unlink()


def main():
    if PENDING.exists():
        recover()
    previous = (ROOT / 'current').resolve(strict=True)
    sha = head()
    if sha == revision(previous):
        return
    attempt = passed(sha)
    if not attempt or (FAILED.exists() and json.loads(FAILED.read_text())['attempt'] == attempt):
        return
    candidate = ROOT / 'releases' / sha
    try:
        if not candidate.exists():
            stage.prepare(sha)
        require(revision(candidate) == sha, 'Staged release differs from requested commit')
        archive_assets("nirvana-production-web-1")
        for name in SITES:
            source = Path('/etc/nginx/sites-available') / name
            write(candidate / (name + '.original'), source.read_bytes())
    except Exception:
        print('Deployment staging failed:', sha, 'CI', attempt, flush=True)
        raise
    rollout(previous, candidate, attempt)


if __name__ == '__main__':
    main()
