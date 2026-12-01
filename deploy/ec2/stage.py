import contextlib
import datetime
import sys
import json
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
import zlib
from pathlib import Path
from urllib.parse import urlsplit



REPO = "ghcr.io/satyendrafantasia/nirvana_application"
ORIGIN = "https://nirvana-spa.in"
ROOT = Path("/opt/nirvana-docker")
ACTIVE = ROOT / "current"

BACKEND = Path("/etc/nirvana/backend.env")
MIGRATION = re.compile(r"V([0-9]+)__[^/]+\.sql")


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def command(*args):
    return subprocess.check_output(args, text=True).strip()


def resolve(target, sha):
    repository = f"{REPO}/{target}"
    tag = f"{repository}:sha-{sha}"
    manifest = json.loads(command("docker", "manifest", "inspect", tag))
    arm = [entry["digest"] for entry in manifest.get("manifests", [])
           if entry.get("platform", {}).get("os") == "linux"
           and entry["platform"].get("architecture") == "arm64"
           and entry["platform"].get("variant", "v8") in ("", "v8")]
    check(len(arm) == 1 and re.fullmatch(r"sha256:[0-9a-f]{64}", arm[0]), f"Ambiguous ARM64 manifest for {tag}")
    ref = repository + "@" + arm[0]
    command("docker", "pull", "--platform", "linux/arm64", ref)
    image, = json.loads(command("docker", "image", "inspect", ref))
    check((image["Os"], image["Architecture"]) == ("linux", "arm64") and
          image["Config"]["Labels"].get("org.opencontainers.image.revision") == sha and
          ref in (image.get("RepoDigests") or []), f"Digest, architecture or revision mismatch for {target}")
    return ref, image["Created"]


@contextlib.contextmanager
def stopped_image(ref):
    container = command("docker", "create", "--network", "none", "--platform", "linux/arm64", ref)
    try:
        yield container
    finally:
        command("docker", "rm", "-v", container)


def history():
    config = dict(line.split("=", 1) for line in BACKEND.read_text().splitlines()
                  if "=" in line and not line.lstrip().startswith("#"))
    jdbc = (config.get("SPRING_DATASOURCE_URL") or config.get("SPA_DB_URL", "")).strip().strip("\"'")
    check(jdbc.startswith(("jdbc:mysql://", "jdbc:mariadb://")), "No production JDBC URL in backend.env")
    uri = urlsplit(jdbc[5:])
    database = uri.path.lstrip("/")
    check(uri.hostname in ("127.0.0.1", "localhost", "::1") and uri.port in (3306, None) and
          re.fullmatch(r"[A-Za-z0-9_]+", database) and not database.startswith("nirvana_stage"),
          "Production JDBC target does not match native MySQL")
    query = ("SELECT version,type,script,IFNULL(checksum,'-'),success FROM flyway_schema_history "
             "ORDER BY installed_rank")
    rows = command("mysql", "--protocol=socket", "--batch", "--raw", "--skip-column-names",
                   "--database=" + database, "-e", query)
    applied = {}
    for line in rows.splitlines():
        version, kind, script, checksum, success = line.split("\t")
        check(success == "1", "Failed Flyway entry in active history")
        if kind in ("SCHEMA", "BASELINE"):
            continue
        match = MIGRATION.fullmatch(script)
        check(kind == "SQL" and match and match[1] == version and version not in applied,
              f"Unrecognized Flyway entry: {version} {kind} {script}")
        applied[version] = (script, int(checksum))
    check({"2", "10"} <= applied.keys(), "Active history is missing the expected V2/V10 migrations")
    return applied


def flyway_crc(blob):
    # Flyway SQL checksums are signed CRC32 over UTF-8 lines with no line separators.
    value = zlib.crc32(re.sub(r"\r\n|\r|\n", "", blob.decode("utf-8-sig")).encode("utf-8"))
    return value if value < 2 ** 31 else value - 2 ** 32


def migrations(jar, dest, applied):
    dest.mkdir(mode=0o755)
    dest.chmod(0o755)  # The non-root application reads this bind mount under root's restrictive umask.
    seen, historical = set(), []
    prefix = "BOOT-INF/classes/db/migration/"
    with zipfile.ZipFile(jar) as archive:
        for entry in archive.infolist():
            if not entry.filename.startswith(prefix):
                continue
            name = entry.filename[len(prefix):]
            match = MIGRATION.fullmatch(name)
            if not match:  # Flyway ignores historical V19_* and V20_* single-underscore files.
                continue
            version, data = match[1], archive.read(entry)
            check(version not in seen, f"Duplicate V{version} in the JAR")
            seen.add(version)
            if version in applied:
                script, checksum = applied[version]
                check(name == script, f"Applied filename differs at V{version}")
                if flyway_crc(data) != checksum:
                    check(version in ("2", "10"), f"Unexpected checksum change at V{version}")
                    data = (ACTIVE / "migrations" / name).read_bytes()
                    check(flyway_crc(data) == checksum, f"Active historical bytes disagree at V{version}")
                    historical.append(version)
            out = dest / name
            out.write_bytes(data)
            out.chmod(0o644)
    check(applied.keys() <= seen, "The image is missing applied migrations: " + str(applied.keys() - seen))
    return sorted(seen - applied.keys(), key=int), sorted(historical, key=int)


def compatible(path):
    return b"-- nirvana:rollback-compatible" in path.read_bytes().splitlines()[:5]


def prepare(sha):
    check(re.fullmatch(r"[0-9a-f]{40}", sha), "Invalid commit SHA")
    dest = ROOT / "releases" / sha
    check(os.geteuid() == 0, "Run as root on the deployment host")
    check(dest.parent.is_dir() and not dest.is_symlink() and
          (not dest.exists() or dest.is_dir() and not any(dest.iterdir())) and
          ACTIVE.resolve(strict=True) != dest.resolve(), "Release directory must be fresh and inactive")
    applied = history()
    with tempfile.TemporaryDirectory(prefix=".prepare-", dir=dest.parent) as scratch:
        tmp = Path(scratch)
        stage = tmp / "release"
        stage.mkdir()
        images = {target: resolve(target, sha) for target in ("app", "web", "backup")}
        with stopped_image(images["app"][0]) as app:
            command("docker", "cp", app + ":/app/app.jar", str(tmp / "app.jar"))
        pending, preserved = migrations(tmp / "app.jar", stage / "migrations", applied)
        for version in pending:
            migration, = (stage / "migrations").glob(f"V{version}__*.sql")
            check(compatible(migration), f"V{version} requires a separately planned migration")
        with stopped_image(images["web"][0]) as web:
            for remote, local in (("/etc/nginx/templates/default.conf.template", "template"),
                                  ("/usr/share/nginx/html/index.html", "index.html")):
                command("docker", "cp", web + ":" + remote, str(tmp / local))
        home = (tmp / "index.html").read_text()
        check(f'rel="canonical" href="{ORIGIN}/"' in home and 'content="index,follow"' in home,
              "Image homepage canonical or indexing directive differs from production")
        entry = re.search(r'<script\b[^>]+src="(/assets/[^"]+\.js)"', home)
        check(entry, "No frontend entry in index.html")
        (stage / "expected-entry").write_text(entry[1])
        template = (tmp / "template").read_text()
        for port, name in ((18088, "web.conf.template"), (18083, "web-preview.conf.template")):
            rendered, count = re.subn(r"(?m)^([ \t]*)listen 8080;[ \t]*$",
                                      rf"\g<1>listen 127.0.0.1:{port};", template)
            check(count == 1 and "${API_UPSTREAM}" in rendered, "Unexpected packaged nginx template")
            (stage / name).write_text(rendered)
            (stage / name).chmod(0o644)
        shutil.copyfile(ACTIVE / "compose.yaml", stage / "compose.yaml")
        compose = (stage / "compose.yaml").read_text()
        mount = "    - /var/lib/nirvana-deployment-status:/run/nirvana/deployment-status:ro"
        if mount not in compose.splitlines():
            anchor = "    - ./migrations:/run/nirvana/migrations:ro"
            check(compose.splitlines().count(anchor) == 1, "Unexpected shared API volume configuration")
            (stage / "compose.yaml").write_text(compose.replace(anchor, anchor + "\n" + mount))
        check("/app/app.jar" not in compose, "Backend image is overridden")
        for expected in ("./migrations:", "./web.conf.template:", str(BACKEND), "${APP_IMAGE",
                         "${WEB_IMAGE", "${BACKUP_IMAGE"):
            check(expected in compose, "Unexpected active compose file; review " + expected)
        refs = "".join(f"{k.upper()}_IMAGE={ref}\n" for k, (ref, _) in images.items())
        (stage / ".env").write_text(refs)
        (stage / ".env").chmod(0o600)
        timestamp = datetime.datetime.now(datetime.timezone.utc).isoformat()
        (stage / "RELEASE").write_text(f"SOURCE_SHA={sha}\nPREPARED_UTC={timestamp}\nORIGIN={ORIGIN}\n" + refs
            + "".join(f"{k.upper()}_IMAGE_CREATED={created}\n" for k, (_, created) in images.items())
            + "PRESERVED_VERSIONS=" + ",".join(preserved) + "\nPENDING_VERSIONS=" + ",".join(pending) + "\n")
        command("docker", "compose", "--project-name", "nirvana-release-check", "--env-file", str(stage / ".env"),
                "-f", str(stage / "compose.yaml"), "--profile", "*", "config", "--quiet")
        stage.chmod(0o700)
        stage.rename(dest)
    print(f"Prepared {dest}; pending migrations: {','.join(pending) or 'none'}")


if __name__ == "__main__":
    prepare(sys.argv[1])
