"""Private, single-request adapter for custom-install 2.1."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import uuid

import custominstall as ci
if os.name == "nt":
    import msvcrt
    import win32crypt
else:
    import fcntl
    from Cryptodome.Cipher import AES
    if sys.platform == "darwin":
        from keyring.backends.macOS import Keyring as Vault
    else:
        from keyring.backends.SecretService import Keyring as Vault

ASSETS = Path(getattr(sys, "_MEIPASS", ci.script_dir))
ci.script_dir = str(ASSETS)
FUSE = ASSETS / "bin" / ("save3ds_fuse.exe" if os.name == "nt" else "save3ds_fuse")
FINAL = ASSETS / "custom-install-finalize.3dsx"


class Problem(Exception):
    pass


def require(ok, message):
    if not ok:
        raise Problem(message)


def emit(**data):
    try:
        print(json.dumps(data), flush=True)
    except OSError:
        # Closing the desktop window should not interrupt a database update.
        pass


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def unique(parent):
    matches = [p for p in parent.iterdir() if p.is_dir() and
               re.fullmatch("[0-9a-fA-F]{32}", p.name)]
    require(len(matches) == 1, "Cannot identify one console on this SD. Check the card.")
    return matches[0]


def vault_key(profile, create):
    service = "app.pocketshelf.desktop"
    try:
        vault = Vault()
        key = vault.get_password(service, profile.name)
        if not key and create:
            key = base64.b64encode(os.urandom(32)).decode()
            vault.set_password(service, profile.name, key)
        if key:
            return base64.b64decode(key, validate=True)
    except Exception:
        raise Problem("Unlock your system keyring before setting up or using a profile.")
    raise Problem("Profile key missing. Update the profile with your original console files.")


def credentials(profile, folder, temp):
    if folder:
        data = {}
        for name in ("boot9.bin", "movable.sed", "seeddb.bin"):
            source = Path(folder) / name
            if name == "seeddb.bin" and not source.exists():
                continue
            require(source.is_file() and 0 < source.stat().st_size <= 4194304,
                    "Choose a folder with this console’s boot9.bin and movable.sed.")
            data[name] = base64.b64encode(source.read_bytes()).decode()
        raw = json.dumps(data).encode()
        if os.name == "nt":
            protected = win32crypt.CryptProtectData(raw, None, None, None, None, 1)
        else:
            cipher = AES.new(vault_key(profile, True), AES.MODE_GCM, nonce=os.urandom(12))
            encrypted, tag = cipher.encrypt_and_digest(raw)
            protected = cipher.nonce + tag + encrypted
    else:
        protected = profile.read_bytes()
        if os.name == "nt":
            raw = win32crypt.CryptUnprotectData(protected, None, None, None, 1)[1]
        else:
            cipher = AES.new(vault_key(profile, False), AES.MODE_GCM, nonce=protected[:12])
            raw = cipher.decrypt_and_verify(protected[28:], protected[12:28])
        data = json.loads(raw)
    for name in ("boot9.bin", "movable.sed", "seeddb.bin"):
        if name in data:
            (temp / name).write_bytes(base64.b64decode(data[name]))
    return protected


def database(sd, temp):
    with tempfile.TemporaryDirectory(dir=temp) as out:
        result = subprocess.run([FUSE, "-b", temp / "boot9.bin", "-m", temp / "movable.sed",
                                 "--sd", sd, "--db", "sdtitle", out, "-x"],
                                capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        require(result.returncode == 0, "Cannot read the SD title database. Check the profile and card.")
        return {f.name.lower() for f in Path(out).iterdir()}


def classify(root, tid, titles, pending):
    target = root / "title" / tid[:8] / tid[8:]
    if tid in titles:
        for pattern in ("*.tmd", "*.app"):
            files = list((target / "content").glob(pattern))
            if not files or any(not f.is_file() or f.stat().st_size == 0 for f in files):
                return "review"
        return "pending" if int(tid, 16) in pending else "installed"
    if target.exists() or tid in titles or int(tid, 16) in pending:
        return "review"
    return "new"


def interrupted_batches(data, root, serial):
    """Older markers have only ID0, ID1 and a list of titles."""
    for marker in (data / "backups").glob("*/in-progress.json"):
        try:
            parent, child, tids = json.loads(marker.read_text())
        except (ValueError, TypeError):
            raise Problem("An incomplete backup record needs review. Keep your backups and check the PC disk.")
        if (parent, child) != (root.parent.name, root.name):
            continue
        volume = marker.parent / "volume.txt"
        if volume.exists() and volume.read_text() != str(serial):
            continue
        yield marker, tids


def partial_manifest(folder):
    """Only disposable base-game staging files, never saves, links or unknown files."""
    entries = []

    def visit(path):
        info = path.lstat()
        if path.is_symlink() or getattr(info, "st_file_attributes", 0) & 0x400:  # Windows reparse point
            raise Problem("Unexpected link in a temporary folder. Leave the card unchanged.")
        name = path.relative_to(folder).as_posix()
        if path.is_dir():
            if name not in (".", "content", "content/cmd", "data"):
                return False
            entries.append((name, None, info.st_mtime_ns))
            return all(visit(item) for item in sorted(path.iterdir()))
        if not re.fullmatch(r"content/(?:[0-9a-f]{8}\.(?:app|tmd)|cmd/[0-9a-f]{8}\.cmd)", name):
            return False
        entries.append((name, info.st_size, info.st_mtime_ns))
        return True

    return entries if visit(folder) else None


def recovery(data, root, req, titles, pending):
    sd = Path(req["path"])
    states = {g["id"]: classify(root, g["tid"], titles, pending) for g in req["games"]}
    partials = {}
    batches = list(interrupted_batches(data, root, req["serial"]))
    for g in req["games"]:
        tid, key = g["tid"], g["id"]
        previous = [marker.parent for marker, tids in batches if tid in tids]
        if not previous:
            continue
        target = root / "title" / tid[:8] / tid[8:]
        # A failed replacement may have removed the previous title. Never treat it as new.
        for archive in previous:
            original = archive / tid
            save = original / "data/00000001.sav"
            current = target / "data/00000001.sav"
            if original.exists() and (states[key] == "new" or
                    (save.exists() and (not current.is_file() or digest(save) != digest(current)))):
                states[key] = "review"
        if states[key] != "new":
            continue
        states[key] = "retry"
        matches = {}
        for folder in sd.glob(f"ci-install-temp-{tid}-*"):
            if not re.fullmatch(f"ci-install-temp-{tid}-[0-9a-f]{{8}}(?:-corrupted)?", folder.name):
                continue
            manifest = partial_manifest(folder)
            if manifest is None:
                states[key] = "review"
                break
            matches[folder.name] = manifest
        if matches and states[key] == "retry":
            partials.update(matches)
    return states, partials


def clean_partials(data, root, sd, partials):
    require(partials, "No verified temporary files to clean. Refresh the card.")
    archive = data / "backups" / uuid.uuid4().hex / "partial"
    archive.mkdir(parents=True)
    emit(stage="Backing up partial files")
    for name, expected in partials.items():
        folder = sd / name
        require(partial_manifest(folder) == expected, "Temporary data changed. Refresh the card.")
        backup(folder, archive / name)
    emit(stage="Cleaning verified temporary files")
    for name, expected in partials.items():
        folder = sd / name
        require(unique(unique(sd / "Nintendo 3DS")) == root and partial_manifest(folder) == expected,
                "Card or temporary files changed. Refresh before retrying.")
        for relative, length, _ in reversed(expected):
            item = folder / relative
            if length is None:
                item.rmdir()
            else:
                item.unlink()


def write_marker(marker, record):
    staged = marker.with_suffix(".tmp")
    with staged.open("w") as file:
        json.dump(record, file)
        file.flush()
        os.fsync(file.fileno())
    staged.replace(marker)


def backup(source, dest):
    if source.is_dir():
        shutil.copytree(source, dest)
        for item in source.rglob("*"):
            if item.is_file():
                require(digest(item) == digest(dest / item.relative_to(source)), "Backup verification failed.")
    else:
        shutil.copy2(source, dest)
        require(digest(source) == digest(dest), "Backup verification failed.")


def ensure_finalizer(final):
    if not final.exists():
        final.parent.mkdir(exist_ok=True)
        staged = final.with_suffix(f".{uuid.uuid4().hex}.tmp")
        with staged.open("xb") as output, FINAL.open("rb") as source:
            shutil.copyfileobj(source, output)
            output.flush()
            os.fsync(output.fileno())
        require(digest(staged) == digest(FINAL), "Could not verify the finalizer. Check the SD.")
        staged.rename(final)
    require(digest(final) == digest(FINAL), "Could not verify the finalizer. Check the SD.")


def reserve_bytes():
    return FINAL.stat().st_size + 1048576


def storage_plan(job, root, games, states):
    """Use the same rounded sizes as the install check. A bad CIA must not hide recovery options."""
    sizes = {}
    replaced = {}
    for game in games:
        key = game["id"]
        if states[key] not in ("new", "installed", "retry"):
            continue
        reader = None
        try:
            reader = job.get_reader(game["path"])
            if reader.tmd.title_id.lower() == game["tid"]:
                sizes[key] = ci.get_install_size(reader)
        except Exception:
            # This is a preview. The installer still validates the full selection before writing.
            continue
        finally:
            if reader is not None:
                reader.close()
        if states[key] == "installed":
            tid = game["tid"]
            folder = root / "title" / tid[:8] / tid[8:]
            replaced[key] = sum(p.stat().st_size for p in folder.rglob("*") if p.is_file())
    return {"sizes": sizes, "replaced": replaced, "reserve": reserve_bytes(),
            "free": ci.get_free_space(job.sd)}


def install(ci_job, root, data, req, states, token, partials=None):
    require(token == req["token"], "Card or selection changed. Refresh before installing.")
    games = req["games"]
    retry = req.get("action") == "retry"
    if retry:
        chosen = [g for g in games if states[g["id"]] == "retry"]
    else:
        chosen = [g for g in games if states[g["id"]] == "new" or
                  (states[g["id"]] == "installed" and g["id"] in req["reinstall"])]
    require(chosen, "No games to prepare.")
    sd = Path(ci_job.sd)
    require(all(not Path(g["path"]).resolve().is_relative_to(sd.resolve()) for g in chosen),
            "Select source games on the PC, outside the destination SD.")
    final = sd / "3ds" / FINAL.name
    require(not final.exists() or digest(final) == digest(FINAL),
            "A different finalizer exists on this SD. Back it up and move it before continuing.")
    if ci_job.seeddb:
        ci.load_seeddb(ci_job.seeddb)
        ci_job.seeddb = None
    ci_job.prepare_titles([g["path"] for g in chosen])
    require([reader.tmd.title_id.lower() for reader, _ in ci_job.readers] ==
            [g["tid"] for g in chosen], "Unsupported or changed game. Rescan your selection.")
    needed, free = ci_job.check_size()
    required = needed + reserve_bytes()
    if retry and partials:
        require(required <= free + partial_size(partials), "Not enough space even after cleanup. Free space on the SD first.")
        clean_partials(data, root, sd, partials)
        _, free = ci_job.check_size()
    require(required <= free, "Not enough free space on the SD.")
    archive = data / "backups" / uuid.uuid4().hex
    archive.mkdir(parents=True)
    emit(stage="Verifying backup")
    backup(root / "dbs", archive / "dbs")
    if (sd / "cifinish.bin").exists():
        backup(sd / "cifinish.bin", archive / "cifinish.bin")
    for game, (reader, _) in zip(chosen, ci_job.readers):
        tid = game["tid"]
        target = root / "title" / tid[:8] / tid[8:]
        if states[game["id"]] == "installed":
            save = target / "data/00000001.sav"
            if (target / "data").exists():
                require(save.is_file() and save.stat().st_size == reader.tmd.save_size
                        and list(save.parent.iterdir()) == [save], "Incompatible save. Reinstall skipped.")
            backup(target, archive / tid)
        else:
            require(not target.exists(), "Game appeared on SD. Refresh and review.")
    require(unique(unique(sd / "Nintendo 3DS")) == root and
            (sd / "cifinish.bin").exists() == (archive / "cifinish.bin").exists() and
            (not (archive / "cifinish.bin").exists() or
             digest(sd / "cifinish.bin") == digest(archive / "cifinish.bin")) and
            digest(root / "dbs/title.db") == digest(archive / "dbs/title.db"),
            "Card changed. Refresh the drive.")
    marker = archive / "in-progress.json"
    (archive / "volume.txt").write_text(str(req.get("serial", "")))
    write_marker(marker, [root.parent.name, root.name, [g["tid"] for g in chosen]])
    # Upstream normally places the finalizer only after the whole batch completes.
    ensure_finalizer(final)
    completed = 0
    emit(stage="Preparing games")

    def update(percent, read, size):
        nonlocal completed
        emit(done=completed + int(read * 1048576))
        if percent == 100:
            completed += int(size * 1048576)

    ci_job.event.update_percentage += update
    result, copied, _ = ci_job.start()
    emit(stage="Checking the prepared batch")
    require(result and not result["failed"] and len(result["installed"]) == len(chosen)
            and copied and digest(final) == digest(FINAL),
            "Batch incomplete. Recheck the card to see which games are ready and retry only unfinished games.")
    pending = ci.load_cifinish(sd / "cifinish.bin")
    titles = database(sd, Path(ci_job.movable).parent)
    for g in chosen:
        tid = g["tid"]
        require(classify(root, tid, titles, pending) == "pending", "Check the SD and backup before retrying.")
        saved = archive / tid / "data/00000001.sav"
        if saved.exists():
            require(digest(saved) == digest(root / "title" / tid[:8] / tid[8:] / "data/00000001.sav"),
                    "Save verification failed. Keep the backup and check the SD.")
    marker.rename(archive / "prepared.json")
    # Retire only the titles verified by this retry. Keep the original backup intact.
    if retry:
        done = {g["tid"] for g in chosen}
        for previous, tids in interrupted_batches(data, root, req["serial"]):
            if done.intersection(tids):
                remaining = [tid for tid in tids if tid not in done]
                if remaining:
                    write_marker(previous, [root.parent.name, root.name, remaining])
                else:
                    previous.rename(previous.with_name("recovered.json"))
    return {"prepared": len(chosen)}


def partial_size(partials):
    return sum(n or 0 for entries in partials.values() for _, n, _ in entries)


def process(req, temp):
    sd = Path(req["path"])
    data = Path(req["data"])
    console = unique(sd / "Nintendo 3DS")
    root = unique(console)
    profile = data / (console.name + ".profile")
    folder = req.get("folder")
    if not folder and not profile.exists():
        require(not req.get("token"), "Card changed. Check the profile again.")
        return {"setup": True}
    data.mkdir(parents=True, exist_ok=True)
    protected = credentials(profile, folder, temp)
    seed = temp / "seeddb.bin"
    job = ci.CustomInstall(sd=str(sd), boot9=str(temp / "boot9.bin"), movable=str(temp / "movable.sed"),
                           seeddb=str(seed) if seed.exists() else None)
    require(job.check_for_id0() and unique(console) == root, "This profile does not match the SD.")
    require(all((root / "dbs" / f).is_file() for f in ("title.db", "import.db")),
            "Missing title databases. Check the SD on your console.")
    titles = database(sd, temp)
    pending = ci.load_cifinish(sd / "cifinish.bin")
    if (sd / "cifinish.bin").exists():
        require((sd / "cifinish.bin").stat().st_size >= 16,
                "Incomplete finalization record. Back up the SD and check your last working backup.")
    if folder:
        staged = profile.with_suffix(".tmp")
        staged.write_bytes(protected)
        staged.replace(profile)
    states, partials = recovery(data, root, req, titles, pending)
    final = sd / "3ds" / FINAL.name
    missing = "pending" in states.values() and not final.exists()
    snapshot = [req["serial"], console.name, root.name, digest(root / "dbs/title.db"), sorted(pending), states,
                [g["tid"] for g in req["games"]], partials, missing]
    token = hashlib.sha256(json.dumps(snapshot, sort_keys=True).encode()).hexdigest()
    if req.get("token"):
        require(req["token"] == token, "Card or selection changed. Refresh before continuing.")
        if req.get("action") == "clean":
            clean_partials(data, root, sd, partials)
            return {"cleaned": True}
        if req.get("action") == "finalizer":
            require(missing, "Refresh the card before restoring the finalizer.")
            ensure_finalizer(final)
            return {"restored": True}
        return install(job, root, data, req, states, token, partials)
    return {"states": states, "token": token, "missingFinalizer": missing,
            "storage": storage_plan(job, root, req["games"], states),
            "partialFolders": len(partials),
            "partialBytes": partial_size(partials)}


def io_message(error):
    code = getattr(error, "winerror", None)
    if code in (19, 5) or isinstance(error, PermissionError):
        return "Write blocked. Check the SD lock switch, folder permissions and other apps using the card."
    if code in (39, 112) or error.errno == 28:
        return "Not enough space. Check free space on both the SD and the PC backup drive."
    if code in (21, 23, 27, 1117, 1167, 1392, 1393) or error.errno == 5:
        return "Disk I/O error. Stop writes, back up readable files and check the reader and card before retrying."
    return "File access failed. Check the card connection, PC backup drive and source files. Recheck before retrying."


def run(req):
    # A worker may still be writing after its parent crashes. The OS releases the lock on exit.
    data = Path(req["data"])
    data.mkdir(parents=True, exist_ok=True)
    with (data / "worker.lock").open("a+b") as lock:
        lock.seek(0)
        try:
            if os.name == "nt":
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise Problem("Another SD job is running. Leave the card connected and check again later.")
        with tempfile.TemporaryDirectory() as directory:
            return process(req, Path(directory))


if __name__ == "__main__":
    if os.name != "nt":
        os.umask(0o077)
    if "--check" in sys.argv:
        assert FUSE.is_file() and FINAL.is_file() and ci.CI_VERSION == "2.1"
        if os.name != "nt":
            subprocess.run([FUSE, "--help"], capture_output=True, check=True)
        sys.exit(0)
    try:
        response = run(json.load(sys.stdin.buffer))
        emit(result=response)
    except Problem as e:
        emit(error=str(e))
    except OSError as e:
        emit(error=io_message(e))
    except Exception:
        emit(error="Check the console files, SD, game compatibility and PC backup space. Refresh before retrying.")
