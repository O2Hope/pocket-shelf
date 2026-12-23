"""Synthetic cards only. No console data, native writes or games required."""
from pathlib import Path
import subprocess
import sys
import tempfile
import json
import unittest
from unittest.mock import Mock, patch

BUILD = Path(__file__).resolve().parents[1] / "src-tauri/target/quick"
sys.path.insert(0, str(BUILD))
import worker


class CardTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.sd = Path(folder.name) / "SD"
        self.data = self.sd.parent / "local"
        self.root = self.sd / "Nintendo 3DS" / ("a" * 32) / ("b" * 32)
        (self.root / "dbs").mkdir(parents=True)
        (self.root / "dbs/title.db").write_bytes(b"test db")
        self.tid = "0004000012345678"
        self.game = self.root / "title" / self.tid[:8] / self.tid[8:]
        self.req = dict(path=str(self.sd), data=str(self.data), token="before",
                        games=[dict(id="1", tid=self.tid, path="example.cia")], reinstall=["1"])
        self.job = Mock(sd=str(self.sd), seeddb=None)
        reader = Mock()
        reader.tmd.title_id = self.tid
        reader.tmd.save_size = 4
        self.job.readers = [(reader, "example.cia")]
        self.job.check_size.return_value = (2000, 5000000)

    def prepare(self, token="before", state="new"):
        with patch.object(worker, "emit"):
            return worker.install(self.job, self.root, self.data, self.req, {"1": state}, token)

    def test_card_changed(self):
        with self.assertRaisesRegex(worker.Problem, "changed"):
            self.prepare("other")
        self.job.start.assert_not_called()

    def test_space(self):
        self.job.check_size.return_value = (2000, 100)
        with self.assertRaisesRegex(worker.Problem, "space"):
            self.prepare()
        self.job.start.assert_not_called()

    def test_storage_preview(self):
        (self.game / "content").mkdir(parents=True)
        (self.game / "content/0.app").write_bytes(b"old game")
        reader = self.job.readers[0][0]
        reader.content_info = [Mock(size=45000)]
        self.job.get_reader.return_value = reader
        games = self.req["games"] + [dict(id="2", tid="0004000012345679", path="pending.cia")]
        with patch.object(worker.ci, "get_free_space", return_value=5000000):
            preview = worker.storage_plan(self.job, self.root, games, {"1": "installed", "2": "pending"})
        self.assertEqual(preview["sizes"], {"1": worker.ci.get_install_size(reader)})
        self.assertEqual(preview["replaced"], {"1": 8})
        self.assertEqual(preview["free"], 5000000)
        self.assertEqual(preview["reserve"], worker.reserve_bytes())
        reader.close.assert_called_once()

    def test_storage_preview_falls_back_if_source_is_unreadable(self):
        self.job.get_reader.side_effect = OSError("unreadable file")
        with patch.object(worker.ci, "get_free_space", return_value=5000000):
            preview = worker.storage_plan(self.job, self.root, self.req["games"], {"1": "retry"})
        self.assertEqual(preview["sizes"], {})

    def test_profile_is_private(self):
        source = self.sd.parent / "dummy"
        source.mkdir()
        for file in ("boot9.bin", "movable.sed"):
            (source / file).write_bytes(b"synthetic sample")
        if sys.platform != "win32":
            vault = Mock()
            vault.get_password.return_value = None
            self.enterContext(patch.object(worker, "Vault", return_value=vault))
        profile = self.sd.parent / "profile"
        with tempfile.TemporaryDirectory() as first, tempfile.TemporaryDirectory() as second:
            profile.write_bytes(worker.credentials(profile, source, Path(first)))
            self.assertNotIn(b"synthetic sample", profile.read_bytes())
            if sys.platform != "win32":
                vault.get_password.return_value = vault.set_password.call_args.args[2]
            worker.credentials(profile, None, Path(second))
            self.assertEqual((Path(second) / "movable.sed").read_bytes(), b"synthetic sample")

    def test_packaged_setup(self):
        req = dict(self.req, token=None)
        result = subprocess.run([BUILD / ("worker.exe" if sys.platform == "win32" else "worker")], input=json.dumps(req).encode(),
                                capture_output=True, check=True)
        self.assertEqual(json.loads(result.stdout), {"result": {"setup": True}})

    def test_ambiguous(self):
        (self.root.parent / ("c" * 32)).mkdir()
        with self.assertRaises(worker.Problem):
            worker.unique(self.root.parent)

    def test_status(self):
        status = lambda entries, pending: worker.classify(self.root, self.tid, entries, pending)
        self.assertEqual(status([], []), "new")
        content = self.game / "content"
        content.mkdir(parents=True)
        self.assertEqual(status([], []), "review")
        self.assertEqual(status([self.tid], []), "review")
        (content / "0.tmd").write_bytes(b"metadata")
        (content / "0.app").write_bytes(b"content")
        self.assertEqual(status([self.tid], []), "installed")
        self.assertEqual(status([self.tid], [int(self.tid, 16)]), "pending")

    def test_backup_failure(self):
        with patch.object(worker, "backup", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                self.prepare()
        self.job.start.assert_not_called()

    def test_prepared_is_pending(self):
        self.job.movable = str(self.sd.parent / "dummy")
        self.job.event.update_percentage = worker.ci.Events().update_percentage

        def prepare_files():
            self.job.event.update_percentage(100, 1, 1)
            content = self.game / "content"
            content.mkdir(parents=True)
            (content / "0.tmd").write_bytes(b"metadata")
            (content / "0.app").write_bytes(b"synthetic")
            self.assertTrue((self.sd / "3ds" / worker.FINAL.name).is_file())
            worker.shutil.copyfile(worker.FINAL, self.sd / "3ds" / worker.FINAL.name)
            worker.ci.save_cifinish(self.sd / "cifinish.bin", {int(self.tid, 16): {"seed": None}})
            return {"installed": [self.tid], "failed": []}, True, 1

        self.job.start.side_effect = prepare_files
        with patch.object(worker, "database", return_value={self.tid}):
            self.assertEqual(self.prepare(), {"prepared": 1})
        self.assertEqual(len(list(self.data.glob("backups/*/prepared.json"))), 1)

    def test_interruption_keeps_backup(self):
        (self.game / "data").mkdir(parents=True)
        (self.game / "data/00000001.sav").write_bytes(b"save")
        self.job.event.update_percentage = worker.ci.Events().update_percentage
        self.job.start.side_effect = OSError("removed")
        with self.assertRaisesRegex(OSError, "removed"):
            self.prepare(state="installed")
        backup = next((self.data / "backups").iterdir())
        self.assertEqual((backup / self.tid / "data/00000001.sav").read_bytes(), b"save")
        self.assertTrue((backup / "in-progress.json").exists())

    def test_skip(self):
        self.req["reinstall"] = []
        for state in ("installed", "review", "pending"):
            with self.assertRaisesRegex(worker.Problem, "No games"):
                self.prepare(state=state)
        self.job.start.assert_not_called()

    def interrupted(self):
        self.req["serial"] = 7
        self.ready = "0004000087654321"
        self.req["games"].append(dict(id="2", tid=self.ready, path="already.cia"))
        self.existing = self.root / "title" / self.ready[:8] / self.ready[8:]
        content = self.existing / "content"
        content.mkdir(parents=True)
        (content / "0.tmd").write_bytes(b"metadata")
        (content / "0.app").write_bytes(b"already prepared")
        (self.existing / "data").mkdir()
        (self.existing / "data/00000001.sav").write_bytes(b"existing save")
        self.marker = self.data / "backups/old/in-progress.json"
        self.marker.parent.mkdir(parents=True)
        self.marker.write_text(json.dumps([self.root.parent.name, self.root.name, [self.ready, self.tid]]))
        self.partial = self.sd / ("ci-install-temp-" + self.tid + "-abcd0123")
        (self.partial / "content/cmd").mkdir(parents=True)
        (self.partial / "data").mkdir()
        (self.partial / "content/00000000.app").write_bytes(b"partial data")
        self.req["action"] = "retry"

    def inspect_batch(self):
        return worker.recovery(self.data, self.root, self.req, {self.ready}, {int(self.ready, 16)})

    def test_legacy_batch_retry_preserves_pending_game(self):
        self.interrupted()
        states, partials = self.inspect_batch()
        self.assertEqual(states, {"1": "retry", "2": "pending"})
        self.assertEqual(worker.partial_size(partials), len(b"partial data"))
        self.job.movable = str(self.sd.parent / "dummy")
        self.job.event.update_percentage = worker.ci.Events().update_percentage

        def retry():
            content = self.game / "content"
            content.mkdir(parents=True)
            (content / "0.tmd").write_bytes(b"metadata")
            (content / "0.app").write_bytes(b"complete")
            worker.ci.save_cifinish(self.sd / "cifinish.bin", {
                int(tid, 16): {"seed": None} for tid in (self.ready, self.tid)})
            return {"installed": [self.tid], "failed": []}, True, 2

        self.job.start.side_effect = retry
        with patch.object(worker, "emit"), patch.object(worker, "database", return_value={self.ready, self.tid}):
            result = worker.install(self.job, self.root, self.data, self.req, states, "before", partials)
        self.assertEqual(result, {"prepared": 1})
        self.job.prepare_titles.assert_called_once_with(["example.cia"])
        self.assertFalse(self.partial.exists())
        self.assertEqual(next(self.data.glob("backups/*/partial/*/content/*.app")).read_bytes(), b"partial data")
        self.assertEqual((self.existing / "data/00000001.sav").read_bytes(), b"existing save")
        self.assertEqual(json.loads(self.marker.read_text())[2], [self.ready])

    def test_unrecognized_or_save_files_block_cleanup(self):
        self.interrupted()
        for relative in ["data/00000001.sav", "content/notes.txt"]:
            extra = self.partial / relative
            extra.write_bytes(b"preserve")
            self.assertEqual(self.inspect_batch(), ({"1": "review", "2": "pending"}, {}))
            extra.unlink()

    def test_interrupted_reinstall_without_original_never_retries(self):
        self.interrupted()
        (self.marker.parent / self.tid).mkdir()
        self.assertEqual(self.inspect_batch(), ({"1": "review", "2": "pending"}, {}))

    def test_unrelated_card_is_ignored(self):
        self.interrupted()
        (self.marker.parent / "volume.txt").write_text("8")
        self.assertEqual(self.inspect_batch(), ({"1": "new", "2": "pending"}, {}))

    def test_changed_or_unverified_temporary_data_is_preserved(self):
        self.interrupted()
        _, partials = self.inspect_batch()
        with patch.object(worker, "emit"), patch.object(worker, "backup", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                worker.clean_partials(self.data, self.root, self.sd, partials)
        (self.partial / "unexpected").write_bytes(b"user file")
        with patch.object(worker, "emit"), self.assertRaises(worker.Problem):
            worker.clean_partials(self.data, self.root, self.sd, partials)
        self.assertEqual((self.partial / "content/00000000.app").read_bytes(), b"partial data")

    def test_drive_errors(self):
        self.assertIn("Disk I/O", worker.io_message(OSError(5, "I/O")))
        self.assertIn("space", worker.io_message(OSError(28, "full")))
        self.assertIn("lock switch", worker.io_message(PermissionError()))


if __name__ == "__main__":
    unittest.main()
