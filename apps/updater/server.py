#!/usr/bin/env python3
"""Minimaler, intern erreichbarer Update-Agent fuer Netzwerkverwaltung."""

from __future__ import annotations

import hashlib
import hmac
import io
import json
import os
import re
import shutil
import subprocess
import tarfile
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any


SEMVER = re.compile(r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$")
SAFE_IMAGE_PART = re.compile(r"^[a-z0-9]+(?:[._/-][a-z0-9]+)*$")
INSTALL_DIR = Path(os.environ.get("INSTALL_DIR", "/installation")).resolve()
STATE_FILE = INSTALL_DIR / ".update-state.json"
SHARED_SECRET = os.environ.get("UPDATER_SHARED_SECRET", "")
UPDATER_VERSION = os.environ.get("UPDATER_VERSION", "development")
REGISTRY = os.environ.get("IMAGE_REGISTRY", "ghcr.io").lower()
NAMESPACE = os.environ.get("IMAGE_NAMESPACE", "mliszok").lower()
GITHUB_REPOSITORY = os.environ.get("GITHUB_REPOSITORY", "mliszok/Netzwerkverwaltung")
GITHUB_TOKEN = os.environ.get("GITHUB_RELEASE_TOKEN", "")
VERIFY_ATTESTATIONS = os.environ.get("VERIFY_ATTESTATIONS", "true").lower() == "true"
MAX_RESPONSE_NOTES = 24_000
COMMAND_TIMEOUT = 900
try:
    CHECK_INTERVAL = max(300, int(os.environ.get("UPDATE_CHECK_INTERVAL_SECONDS", "21600")))
except ValueError:
    CHECK_INTERVAL = 21600
state_lock = threading.Lock()
operation_lock = threading.Lock()
SOURCE_FILE = INSTALL_DIR / ".update-source.json"
SOURCE_MODE = "environment"
ENVIRONMENT_SOURCE = {"repository": GITHUB_REPOSITORY, "registry": REGISTRY, "namespace": NAMESPACE,
                      "token": GITHUB_TOKEN, "verifyAttestations": VERIFY_ATTESTATIONS, "mode": "environment"}


def source_snapshot() -> dict[str, Any]:
    return {"mode": SOURCE_MODE, "repository": GITHUB_REPOSITORY, "registry": REGISTRY,
            "namespace": NAMESPACE, "token": GITHUB_TOKEN, "verifyAttestations": VERIFY_ATTESTATIONS}


def public_source() -> dict[str, Any]:
    value = source_snapshot()
    value["hasToken"] = bool(value.pop("token"))
    value["fingerprint"] = hashlib.sha256(json.dumps(source_snapshot(), sort_keys=True).encode()).hexdigest()
    return value


def activate_source(value: dict[str, Any]) -> None:
    global REGISTRY, NAMESPACE, GITHUB_REPOSITORY, GITHUB_TOKEN, VERIFY_ATTESTATIONS, SOURCE_MODE
    REGISTRY, NAMESPACE = value["registry"], value["namespace"]
    GITHUB_REPOSITORY, GITHUB_TOKEN = value["repository"], value["token"]
    VERIFY_ATTESTATIONS, SOURCE_MODE = value["verifyAttestations"], value["mode"]


def source_key() -> bytes:
    secret = os.environ.get("NV_SECRET_KEY") or env_value("NV_SECRET_KEY")
    if len(secret) < 16:
        raise ValueError("NV_SECRET_KEY fehlt oder ist zu kurz. Update-Quelle wurde nicht gespeichert.")
    return hashlib.scrypt(secret.encode(), salt=b"nv-snmp-secret", n=16384, r=8, p=1, dklen=32)


def encrypt_source_token(token: str) -> str:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    iv = os.urandom(12)
    encrypted = AESGCM(source_key()).encrypt(iv, token.encode(), None)
    return ":".join(("v1", iv.hex(), encrypted[-16:].hex(), encrypted[:-16].hex()))


def decrypt_source_token(value: str) -> str:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    prefix, iv, tag, ciphertext = value.split(":")
    if prefix != "v1":
        raise ValueError("Ungültiges Tokenformat.")
    return AESGCM(source_key()).decrypt(bytes.fromhex(iv), bytes.fromhex(ciphertext + tag), None).decode()


def load_source() -> None:
    if not SOURCE_FILE.exists():
        return
    try:
        value = json.loads(SOURCE_FILE.read_text(encoding="utf-8"))
        value["token"] = decrypt_source_token(value.pop("tokenEnc")) if value.get("tokenEnc") else ""
        activate_source(validate_source(value))
    except Exception as error:
        raise RuntimeError("Gespeicherte Update-Quelle kann nicht sicher geladen werden. NV_SECRET_KEY und Sicherung prüfen.") from error


def validate_source(value: dict[str, Any]) -> dict[str, Any]:
    mode = value.get("mode")
    if mode not in {"official", "custom", "environment"}:
        raise ValueError("Update-Quelle ungültig.")
    repository = str(value.get("repository", ""))
    registry, namespace = str(value.get("registry", "")).lower(), str(value.get("namespace", "")).lower()
    if mode == "official":
        repository, registry, namespace = "mliszok/Netzwerkverwaltung", "ghcr.io", "mliszok"
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,99}/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}", repository):
        raise ValueError("GitHub-Repository als Besitzer/Name angeben.")
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]*(?::[1-9][0-9]{0,4})?", registry) or not SAFE_IMAGE_PART.fullmatch(namespace):
        raise ValueError("Registry oder Image-Namensraum ungültig.")
    if not isinstance(value.get("verifyAttestations"), bool):
        raise ValueError("Artefaktprüfung ausdrücklich festlegen.")
    token = value.get("token", "")
    if not isinstance(token, str) or len(token) > 2000 or any(char.isspace() for char in token):
        raise ValueError("GitHub-Token ungültig.")
    return {"mode": mode, "repository": repository, "registry": registry, "namespace": namespace,
            "token": token, "verifyAttestations": value["verifyAttestations"]}


def configure_source(body: dict[str, Any], save: bool) -> dict[str, Any]:
    if not operation_lock.acquire(blocking=False):
        raise RuntimeError("Es läuft bereits eine Update- oder Prüfoperation.")
    previous = source_snapshot()
    previous_file = None
    persisted = False
    try:
        previous_file = SOURCE_FILE.read_bytes() if SOURCE_FILE.exists() else None
        if save and body.get("expectedFingerprint") != public_source()["fingerprint"]:
            raise RuntimeError("Die Update-Quelle wurde inzwischen geändert. Einstellungen neu laden.")
        candidate = dict(body)
        if "token" not in candidate:
            candidate["token"] = previous["token"] if all(candidate.get(key) == previous[key] for key in ("repository", "registry", "namespace")) else ENVIRONMENT_SOURCE["token"] if candidate.get("mode") == "official" else ""
        if candidate.pop("clearToken", False):
            candidate["token"] = ""
        candidate = validate_source(candidate)
        activate_source(candidate)
        latest = github_latest()
        response = {"source": public_source(), "latest": latest}
        if save:
            stored = dict(candidate)
            token = stored.pop("token")
            stored["tokenEnc"] = encrypt_source_token(token) if token else None
            temporary = SOURCE_FILE.with_suffix(".tmp")
            temporary.write_text(json.dumps(stored), encoding="utf-8")
            temporary.chmod(0o600)
            temporary.replace(SOURCE_FILE)
            persisted = True
            state = read_state()
            state.update({"latest": latest, "lastCheckedAt": now()})
            write_state(state)
        return response
    except Exception:
        if persisted:
            if previous_file is None:
                SOURCE_FILE.unlink(missing_ok=True)
            else:
                temporary = SOURCE_FILE.with_suffix('.rollback.tmp')
                temporary.write_bytes(previous_file)
                temporary.chmod(0o600)
                temporary.replace(SOURCE_FILE)
        activate_source(previous)
        raise
    finally:
        if not save or not SOURCE_FILE.exists():
            activate_source(previous)
        elif save:
            # On a failed validation/write keep the previous in-memory source.
            try:
                load_source()
            except Exception:
                activate_source(previous)
        operation_lock.release()


def write_source_environment(values: dict[str, str | None]) -> None:
    path = INSTALL_DIR / ".env"
    lines = [line for line in path.read_text(encoding="utf-8").splitlines() if not any(line.startswith(key + "=") for key in values)]
    lines.extend(key + "=" + value for key, value in values.items() if value is not None)
    temporary = path.with_name(".env.source.tmp")
    temporary.write_text("\n".join(lines) + "\n", encoding="utf-8")
    temporary.chmod(path.stat().st_mode & 0o777)
    temporary.replace(path)


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def read_state_unlocked() -> dict[str, Any]:
    if not STATE_FILE.exists():
        return {"latest": None, "lastCheckedAt": None, "job": None}
    try:
        return json.loads(STATE_FILE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"latest": None, "lastCheckedAt": None, "job": None}


def read_state() -> dict[str, Any]:
    with state_lock:
        return read_state_unlocked()


def recover_interrupted_job() -> None:
    """Genau einmal beim Start aufrufen.

    Steht beim Start noch ein Auftrag auf "queued" oder "running", kann er nur
    von einem vorherigen Prozess stammen und wird nie zu Ende laufen.

    Diese Bereinigung darf ausdruecklich NICHT in read_state() stehen: Dort lief
    sie bei jedem Lesezugriff und damit auch waehrend eines voellig gesunden
    Laufs - der erste Statusabruf der Oberflaeche hat den gerade gestarteten
    Auftrag sofort als "abgebrochen" markiert. Der Fortschritt war nie sichtbar
    und die tatsaechliche Fehlermeldung wurde ueberschrieben.
    """
    with state_lock:
        state = read_state_unlocked()
        job = state.get("job")
        if isinstance(job, dict) and job.get("state") in {"queued", "running"}:
            job.update({
                "state": "failed",
                "stage": "interrupted",
                "message": "Der Update-Dienst wurde während des Vorgangs neu gestartet.",
                "finishedAt": now(),
            })
            write_state_unlocked(state)


def write_state_unlocked(state: dict[str, Any]) -> None:
    INSTALL_DIR.mkdir(parents=True, exist_ok=True)
    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    os.chmod(tmp, 0o600)
    tmp.replace(STATE_FILE)


def write_state(state: dict[str, Any]) -> None:
    with state_lock:
        write_state_unlocked(state)


def env_value(key: str) -> str:
    env_file = INSTALL_DIR / ".env"
    if not env_file.exists():
        return ""
    result = ""
    for line in env_file.read_text(encoding="utf-8").splitlines():
        if line.startswith(f"{key}="):
            result = line.split("=", 1)[1]
    return result


def semver_tuple(version: str) -> tuple[int, int, int]:
    match = SEMVER.fullmatch(version)
    if not match:
        raise ValueError("Ungültige Versionsnummer.")
    return tuple(int(part) for part in match.groups())


def image(name: str, version: str) -> str:
    if not SAFE_IMAGE_PART.fullmatch(NAMESPACE) or not SAFE_IMAGE_PART.fullmatch(name):
        raise RuntimeError("Ungültiger Image-Namespace.")
    if not re.fullmatch(r"[a-z0-9.-]+(?::\d+)?", REGISTRY):
        raise RuntimeError("Ungültige Registry.")
    semver_tuple(version)
    return f"{REGISTRY}/{NAMESPACE}/{name}:{version}"


def run(command: list[str], timeout: int = COMMAND_TIMEOUT, env: dict[str, str | None] | None = None) -> str:
    merged_env = os.environ.copy()
    if env:
        for key, value in env.items():
            if value is None:
                merged_env.pop(key, None)
            else:
                merged_env[key] = value
    completed = subprocess.run(
        command,
        cwd=INSTALL_DIR,
        env=merged_env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        timeout=timeout,
        check=False,
    )
    if completed.returncode != 0:
        tail = completed.stdout[-4000:].strip()
        raise RuntimeError(f"Befehl fehlgeschlagen ({command[0]}, Exit {completed.returncode}): {tail}")
    return completed.stdout


def github_latest() -> dict[str, Any]:
    url = f"https://api.github.com/repos/{GITHUB_REPOSITORY}/releases/latest"
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "netzwerkverwaltung-updater",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if GITHUB_TOKEN:
        headers["Authorization"] = f"Bearer {GITHUB_TOKEN}"
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            data = json.loads(response.read(1_000_000).decode("utf-8"))
    except urllib.error.HTTPError as error:
        if error.code in {401, 403, 404}:
            raise RuntimeError(
                "Privater GitHub-Release nicht lesbar. GITHUB_RELEASE_TOKEN mit Contents: Read prüfen."
            ) from error
        raise RuntimeError(f"GitHub-Releaseprüfung fehlgeschlagen (HTTP {error.code}).") from error
    except (OSError, json.JSONDecodeError) as error:
        raise RuntimeError("GitHub-Releaseprüfung ist derzeit nicht erreichbar.") from error

    version = str(data.get("tag_name", "")).removeprefix("v")
    semver_tuple(version)
    if data.get("draft") or data.get("prerelease"):
        raise RuntimeError("Der neueste Release ist kein stabiler Release.")
    digest_asset = next((asset for asset in data.get("assets", []) if asset.get("name") == "image-digests.json"), None)
    if not digest_asset or not digest_asset.get("url"):
        raise RuntimeError("Der GitHub-Release enthält kein Image-Digest-Manifest.")
    digest_headers = dict(headers)
    digest_headers["Accept"] = "application/octet-stream"
    try:
        digest_request = urllib.request.Request(str(digest_asset["url"]), headers=digest_headers)
        with urllib.request.urlopen(digest_request, timeout=20) as response:
            digest_manifest = json.loads(response.read(100_000).decode("utf-8"))
    except (OSError, urllib.error.HTTPError, json.JSONDecodeError) as error:
        raise RuntimeError("Image-Digest-Manifest konnte nicht geladen werden.") from error
    if not isinstance(digest_manifest, dict):
        raise RuntimeError("Image-Digest-Manifest hat ein ungültiges Format.")
    expected_names = {
        "netzwerkverwaltung-api", "netzwerkverwaltung-web", "netzwerkverwaltung-updater"
    }
    digests = digest_manifest.get("images", {})
    if not isinstance(digests, dict) or digest_manifest.get("version") != version or set(digests) != expected_names:
        raise RuntimeError("Image-Digest-Manifest passt nicht zum Release.")
    if not all(re.fullmatch(r"sha256:[a-f0-9]{64}", str(value)) for value in digests.values()):
        raise RuntimeError("Image-Digest-Manifest enthält ungültige Prüfsummen.")
    return {
        "version": version,
        "name": str(data.get("name") or f"Version {version}"),
        "publishedAt": data.get("published_at"),
        "notes": str(data.get("body") or "")[:MAX_RESPONSE_NOTES],
        "url": data.get("html_url"),
        "digests": digests,
    }


def computed_status(state: dict[str, Any] | None = None) -> dict[str, Any]:
    state = state or read_state()
    current = env_value("APP_VERSION") or "unknown"
    latest = state.get("latest")
    available = False
    if isinstance(latest, dict) and SEMVER.fullmatch(current) and SEMVER.fullmatch(str(latest.get("version", ""))):
        available = semver_tuple(str(latest["version"])) > semver_tuple(current)
    return {
        "configured": True,
        "currentVersion": current,
        "updaterVersion": UPDATER_VERSION,
        "latest": latest,
        "updateAvailable": available,
        "lastCheckedAt": state.get("lastCheckedAt"),
        "job": state.get("job"),
        "source": public_source(),
    }


def check_release() -> dict[str, Any]:
    latest = github_latest()
    state = read_state()
    state["latest"] = latest
    state["lastCheckedAt"] = now()
    write_state(state)
    return computed_status(state)


def verify_attestation(image_ref: str) -> None:
    if not VERIFY_ATTESTATIONS:
        return
    if not GITHUB_TOKEN:
        raise RuntimeError("Für die Artefaktprüfung fehlt GITHUB_RELEASE_TOKEN.")
    run(
        ["gh", "attestation", "verify", f"oci://{image_ref}", "-R", GITHUB_REPOSITORY],
        timeout=180,
        env={"GH_TOKEN": GITHUB_TOKEN},
    )


def verify_image_digest(image_ref: str, expected: str) -> None:
    output = run(["docker", "image", "inspect", "--format", "{{json .RepoDigests}}", image_ref], timeout=30)
    try:
        repo_digests = json.loads(output)
    except json.JSONDecodeError as error:
        raise RuntimeError("Lokaler Image-Digest konnte nicht gelesen werden.") from error
    if not any(str(item).endswith(f"@{expected}") for item in repo_digests):
        raise RuntimeError(f"Image-Digest stimmt nicht mit dem GitHub-Release überein: {image_ref}")


def verify_checksums(root: Path) -> None:
    checksum_file = root / "SHA256SUMS"
    if not checksum_file.is_file():
        raise RuntimeError("Deployment-Paket enthält keine SHA256SUMS-Datei.")
    for line in checksum_file.read_text(encoding="utf-8").splitlines():
        expected, relative = line.split("  ", 1)
        candidate = (root / relative).resolve()
        if root not in candidate.parents or not candidate.is_file():
            raise RuntimeError(f"Ungültiger Pfad im Deployment-Paket: {relative}")
        actual = hashlib.sha256(candidate.read_bytes()).hexdigest()
        if not hmac.compare_digest(expected, actual):
            raise RuntimeError(f"Prüfsumme stimmt nicht: {relative}")


RELEASE_DIR_IN_IMAGE = "/opt/netzwerkverwaltung/release/."


def copy_from_container(container_id: str, destination: Path) -> None:
    """Deployment-Dateien aus dem Pruefcontainer holen.

    Bevorzugt `docker cp`. Auf Systemen mit aelterem Kernel scheitert das beim
    Setzen der Dateirechte ("fchmodat2 ...: bad address"), weil neuere
    Docker-CLIs einen Systemaufruf ab Linux 6.6 verwenden. Dann wird derselbe
    Inhalt als tar-Strom geholt und in Python entpackt - das kommt ohne die
    Rechtelogik der CLI aus. Der Filter "data" weist absolute Pfade, "..",
    Links nach aussen und Sonderdateien ab; die Inhalte werden anschliessend
    ohnehin gegen SHA256SUMS geprueft.
    """
    try:
        run(["docker", "cp", f"{container_id}:{RELEASE_DIR_IN_IMAGE}", str(destination)], timeout=60)
        return
    except RuntimeError as error:
        print(f"[update] docker cp fehlgeschlagen, weiche auf tar-Strom aus: {error}", flush=True)

    completed = subprocess.run(
        ["docker", "cp", f"{container_id}:{RELEASE_DIR_IN_IMAGE}", "-"],
        cwd=INSTALL_DIR,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=60,
        check=False,
    )
    if completed.returncode != 0 or not completed.stdout:
        detail = completed.stderr.decode("utf-8", "replace")[-2000:].strip()
        raise RuntimeError(f"Deployment-Dateien konnten nicht entpackt werden: {detail}")
    with tarfile.open(fileobj=io.BytesIO(completed.stdout), mode="r|") as archive:
        archive.extractall(destination, filter="data")


def extract_release_bundle(version: str, destination: Path, expected_digest: str) -> None:
    updater_image = image("netzwerkverwaltung-updater", version)
    run(["docker", "pull", updater_image], timeout=300)
    verify_image_digest(updater_image, expected_digest)
    verify_attestation(updater_image)
    container_id = run(["docker", "create", updater_image], timeout=30).strip()
    if not re.fullmatch(r"[a-f0-9]{12,64}", container_id):
        raise RuntimeError("Temporärer Prüfcontainer konnte nicht erstellt werden.")
    try:
        copy_from_container(container_id, destination)
    finally:
        subprocess.run(["docker", "rm", "-f", container_id], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    verify_checksums(destination)
    notes = json.loads((destination / "release-notes.json").read_text(encoding="utf-8"))
    if not any(entry.get("version") == version for entry in notes.get("releases", [])):
        raise RuntimeError(f"Deployment-Paket enthält keine Release-Notiz für {version}.")


DEPLOY_FILES = [
    "docker-compose.prod.yml",
    "docker-compose.cs.yml",
    "docker-compose.updater.yml",
    ".env.production.example",
    "INSTALLATION.md",
    "release-notes.json",
]


def backup_deployment(destination: Path) -> None:
    destination.mkdir(parents=True, exist_ok=False)
    for relative in DEPLOY_FILES:
        source = INSTALL_DIR / relative
        if source.is_file():
            shutil.copy2(source, destination / relative)
    scripts = INSTALL_DIR / "scripts" / "deploy"
    if scripts.is_dir():
        shutil.copytree(scripts, destination / "scripts" / "deploy")


def install_file(quelle: Path, ziel: Path) -> None:
    """Eine Datei ersetzen, auch wenn das Ziel schreibgeschuetzt ist.

    Die Skripte im Release-Paket sind bewusst 0555 – lesbar und ausfuehrbar,
    aber nicht schreibbar. Beim ersten Ausrollen landen sie mit diesen Rechten
    unter /installation. Ein direktes Ueberschreiben (shutil.copy2) scheitert
    dann beim naechsten Update an EACCES: Der Dienst laeuft mit cap_drop: ALL
    und darf Dateirechte auch als Eigentuemer nicht uebergehen.

    Schreiben unter temporaerem Namen mit anschliessendem Umbenennen braucht
    nur das Schreibrecht am Verzeichnis – und ist zusaetzlich atomar, sodass
    ein Abbruch keine halb geschriebene Datei hinterlaesst.
    """
    ziel.parent.mkdir(parents=True, exist_ok=True)
    temp = ziel.with_name(f".{ziel.name}.nv-neu.{os.getpid()}")
    try:
        shutil.copyfile(quelle, temp)
        shutil.copymode(quelle, temp)
        os.replace(temp, ziel)
    finally:
        if temp.exists():
            temp.unlink()


def install_deployment(source: Path) -> None:
    for relative in DEPLOY_FILES:
        candidate = source / relative
        if candidate.is_file():
            install_file(candidate, INSTALL_DIR / relative)
    source_scripts = source / "scripts" / "deploy"
    if not source_scripts.is_dir():
        raise RuntimeError("Deployment-Paket enthält keine Update-Skripte.")
    target_scripts = INSTALL_DIR / "scripts" / "deploy"
    target_scripts.mkdir(parents=True, exist_ok=True)
    for datei in sorted(source_scripts.rglob("*")):
        if datei.is_file():
            install_file(datei, target_scripts / datei.relative_to(source_scripts))
    for script in target_scripts.glob("*.sh"):
        script.chmod(script.stat().st_mode | 0o100)


def schedule_self_refresh(version: str, job_id: str) -> None:
    """Ersetzt den Agenten zuletzt aus einem unabhaengigen Einmal-Container."""
    current_container = os.environ.get("HOSTNAME", "")
    if not re.fullmatch(r"[a-f0-9]{12,64}", current_container):
        raise RuntimeError("Eigener Updater-Container konnte nicht sicher bestimmt werden.")
    try:
        mounts = json.loads(run(["docker", "inspect", "--format", "{{json .Mounts}}", current_container], timeout=30))
    except json.JSONDecodeError as error:
        raise RuntimeError("Updater-Mounts konnten nicht gelesen werden.") from error
    if not isinstance(mounts, list) or not all(isinstance(item, dict) for item in mounts):
        raise RuntimeError("Updater-Mounts haben ein ungueltiges Format.")
    install_source = next((item.get("Source") for item in mounts if item.get("Destination") == "/installation"), "")
    docker_config_source = next((
        item.get("Source") for item in mounts
        if item.get("Destination") in {"/docker-config", "/root/.docker"}
    ), "")
    if not install_source or install_source == "/" or not docker_config_source:
        raise RuntimeError("Updater-Mounts konnten nicht sicher bestimmt werden.")
    host_uid = os.environ.get("UPDATER_HOST_UID", "0")
    host_gid = os.environ.get("UPDATER_HOST_GID", "0")
    socket_gid = os.environ.get("UPDATER_DOCKER_SOCKET_GID", "0")
    if not all(re.fullmatch(r"\d+", value) for value in (host_uid, host_gid, socket_gid)):
        raise RuntimeError("Updater-Benutzer- oder Gruppen-ID ist ungueltig.")
    helper_name = f"nv-updater-refresh-{job_id[:8]}"
    helper_script = (
        "sleep 8; "
        "project=$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' /installation/.env | tail -n 1); "
        "[ -n \"$project\" ] || project=netzwerkverwaltung; "
        "exec env INSTALLATION_PATH=\"$NV_INSTALL_SOURCE\" "
        "UPDATER_DOCKER_CONFIG_PATH=\"$NV_DOCKER_CONFIG_SOURCE\" "
        "DOCKER_CONFIG=/docker-config HOME=/tmp "
        "docker compose --env-file /installation/.env -p \"${project}-updater\" "
        "-f /installation/docker-compose.updater.yml up -d --no-deps --force-recreate updater"
    )
    run([
        "docker", "run", "-d", "--rm", "--name", helper_name,
        "--user", f"{host_uid}:{host_gid}", "--group-add", socket_gid,
        "--network", "none", "--read-only", "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges:true", "--pids-limit", "100",
        "--tmpfs", "/tmp:size=128m,mode=1777",
        "-e", f"NV_INSTALL_SOURCE={install_source}",
        "-e", f"NV_DOCKER_CONFIG_SOURCE={docker_config_source}",
        "--volumes-from", current_container,
        "--entrypoint", "sh", image("netzwerkverwaltung-updater", version),
        "-c", helper_script,
    ], timeout=30)


def update_job(job_id: str, version: str) -> None:
    state = read_state()
    job = state["job"]

    def progress(stage: str, message: str) -> None:
        current_state = read_state()
        current_job = current_state.get("job") or job
        current_job.update({"state": "running", "stage": stage, "message": message})
        current_state["job"] = current_job
        write_state(current_state)

    rollback_dir = INSTALL_DIR / ".update-rollback" / job_id
    source_keys = ["IMAGE_REGISTRY", "IMAGE_NAMESPACE", "GITHUB_REPOSITORY", "VERIFY_ATTESTATIONS"]
    previous_environment = {key: env_value(key) or None for key in source_keys}
    source_changed = False
    try:
        progress("verify", "Release und Artefakt-Herkunft werden geprüft.")
        latest = github_latest()
        if latest["version"] != version:
            raise RuntimeError("Die Zielversion ist nicht mehr der neueste stabile Release.")
        for name in ("netzwerkverwaltung-api", "netzwerkverwaltung-web"):
            image_ref = image(name, version)
            run(["docker", "pull", image_ref], timeout=600)
            verify_image_digest(image_ref, latest["digests"][name])
            verify_attestation(image_ref)

        with tempfile.TemporaryDirectory(prefix="nv-update-") as temporary:
            staged = Path(temporary)
            progress("stage", "Geprüfte Deployment-Dateien werden vorbereitet.")
            extract_release_bundle(version, staged, latest["digests"]["netzwerkverwaltung-updater"])
            backup_deployment(rollback_dir)
            install_deployment(staged)

        progress("backup", "Datenbankbackup und Containerupdate werden ausgeführt.")
        write_source_environment({"IMAGE_REGISTRY": REGISTRY, "IMAGE_NAMESPACE": NAMESPACE,
                                  "GITHUB_REPOSITORY": GITHUB_REPOSITORY,
                                  "VERIFY_ATTESTATIONS": str(VERIFY_ATTESTATIONS).lower()})
        source_changed = True
        output = run(["sh", str(INSTALL_DIR / "scripts" / "deploy" / "update.sh"), version], timeout=COMMAND_TIMEOUT,
                     env={"NV_ROLLBACK_REGISTRY": previous_environment["IMAGE_REGISTRY"] or "ghcr.io",
                          "NV_ROLLBACK_NAMESPACE": previous_environment["IMAGE_NAMESPACE"] or "mliszok",
                          "NV_ROLLBACK_REPOSITORY": previous_environment["GITHUB_REPOSITORY"] or "mliszok/Netzwerkverwaltung",
                          "NV_ROLLBACK_VERIFY": previous_environment["VERIFY_ATTESTATIONS"] or "true",
                          # Compose shell variables override --env-file. Do not let
                          # the old updater container override the newly selected source.
                          "IMAGE_REGISTRY": None, "IMAGE_NAMESPACE": None,
                          "GITHUB_REPOSITORY": None, "VERIFY_ATTESTATIONS": None,
                          "APP_VERSION": None})
        backup_path = next((line.strip() for line in output.splitlines() if line.strip().endswith(".dump")), None)

        final_state = read_state()
        final_state["latest"] = latest
        final_state["lastCheckedAt"] = now()
        final_state["job"].update({
            "state": "success",
            "stage": "complete",
            "message": f"Update auf {version} erfolgreich. Oberfläche bitte neu laden.",
            "finishedAt": now(),
            "backupPath": backup_path,
        })
        write_state(final_state)
        try:
            schedule_self_refresh(version, job_id)
        except Exception as refresh_error:
            final_state = read_state()
            final_state["job"]["message"] += (
                " Die Anwendung wurde aktualisiert; nv-updater konnte sich nicht automatisch "
                f"neu starten ({str(refresh_error)[-500:]}). Installationsskript erneut ausfuehren."
            )
            write_state(final_state)
    except Exception as error:  # Status muss auch bei externen CLI-Fehlern erhalten bleiben.
        if source_changed:
            try:
                write_source_environment(previous_environment)
            except Exception:
                pass
        if rollback_dir.is_dir():
            try:
                install_deployment(rollback_dir)
            except Exception:
                pass
        failed_state = read_state()
        failed_state["job"].update({
            "state": "failed",
            "stage": "failed",
            "message": str(error)[-4000:],
            "finishedAt": now(),
        })
        write_state(failed_state)
    finally:
        operation_lock.release()


def queue_update(version: str) -> dict[str, Any]:
    semver_tuple(version)
    current = env_value("APP_VERSION")
    if not SEMVER.fullmatch(current) or semver_tuple(version) <= semver_tuple(current):
        raise ValueError("Zielversion muss neuer als die installierte Version sein.")
    state = read_state()
    latest = state.get("latest")
    if not isinstance(latest, dict) or latest.get("version") != version:
        raise ValueError("Zielversion wurde noch nicht als neuester stabiler Release geprüft.")
    if not operation_lock.acquire(blocking=False):
        raise RuntimeError("Es läuft bereits eine Update- oder Prüfoperation.")
    job_id = str(uuid.uuid4())
    state["job"] = {
        "id": job_id,
        "state": "queued",
        "stage": "queued",
        "message": "Update wurde eingeplant.",
        "fromVersion": current,
        "toVersion": version,
        "startedAt": now(),
        "finishedAt": None,
    }
    write_state(state)
    threading.Thread(target=update_job, args=(job_id, version), daemon=True).start()
    return computed_status(state)


def scheduled_checks() -> None:
    # Kurz nach dem Start und danach regelmaessig pruefen. Fehler bleiben lokal
    # protokolliert; die letzte erfolgreiche Information wird nicht verworfen.
    time.sleep(5)
    while True:
        if operation_lock.acquire(blocking=False):
            try:
                check_release()
            except Exception as error:
                print(f"[update-check] {error}", flush=True)
            finally:
                operation_lock.release()
        time.sleep(CHECK_INTERVAL)


class Handler(BaseHTTPRequestHandler):
    server_version = "nv-updater"

    def log_message(self, format_string: str, *args: Any) -> None:
        print(f"[http] {self.address_string()} {format_string % args}", flush=True)

    def send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def authorized(self) -> bool:
        supplied = self.headers.get("X-Updater-Token", "")
        return bool(SHARED_SECRET) and hmac.compare_digest(supplied, SHARED_SECRET)

    def json_body(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        if length < 0 or length > 4096:
            raise ValueError("Anfrage ist zu groß.")
        raw = self.rfile.read(length)
        body = json.loads(raw or b"{}")
        if not isinstance(body, dict):
            raise ValueError("JSON-Objekt erwartet.")
        return body

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/health":
            self.send_json(HTTPStatus.OK, {"status": "ok", "version": UPDATER_VERSION})
            return
        if not self.authorized():
            self.send_json(HTTPStatus.UNAUTHORIZED, {"message": "Nicht autorisiert."})
            return
        if self.path == "/v1/status":
            self.send_json(HTTPStatus.OK, computed_status())
            return
        if self.path == "/v1/source":
            self.send_json(HTTPStatus.OK, public_source())
            return
        self.send_json(HTTPStatus.NOT_FOUND, {"message": "Nicht gefunden."})

    def do_POST(self) -> None:  # noqa: N802
        if not self.authorized():
            self.send_json(HTTPStatus.UNAUTHORIZED, {"message": "Nicht autorisiert."})
            return
        try:
            body = self.json_body()
            if self.path in {"/v1/source/preview", "/v1/source/save"}:
                self.send_json(HTTPStatus.OK, configure_source(body, self.path.endswith("/save")))
                return
            if self.path == "/v1/check":
                if not operation_lock.acquire(blocking=False):
                    raise RuntimeError("Es läuft bereits eine Update- oder Prüfoperation.")
                try:
                    self.send_json(HTTPStatus.OK, check_release())
                finally:
                    operation_lock.release()
                return
            if self.path == "/v1/update":
                version = body.get("version")
                if not isinstance(version, str):
                    raise ValueError("Version fehlt.")
                self.send_json(HTTPStatus.ACCEPTED, queue_update(version))
                return
            self.send_json(HTTPStatus.NOT_FOUND, {"message": "Nicht gefunden."})
        except ValueError as error:
            self.send_json(HTTPStatus.BAD_REQUEST, {"message": str(error)})
        except RuntimeError as error:
            self.send_json(HTTPStatus.CONFLICT, {"message": str(error)})
        except Exception:
            self.send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"message": "Interner Update-Fehler."})


def main() -> None:
    if len(SHARED_SECRET) < 32:
        raise SystemExit("UPDATER_SHARED_SECRET muss mindestens 32 Zeichen lang sein.")
    if not INSTALL_DIR.is_dir() or not (INSTALL_DIR / ".env").is_file():
        raise SystemExit("Installationsverzeichnis oder .env fehlt.")
    load_source()
    recover_interrupted_job()
    write_state(read_state())
    threading.Thread(target=scheduled_checks, daemon=True).start()
    server = ThreadingHTTPServer(("0.0.0.0", 8080), Handler)
    print(f"nv-updater {UPDATER_VERSION} bereit", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
