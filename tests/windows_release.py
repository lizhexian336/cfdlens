"""Offline tests. No GitHub credentials or remote writes."""
import hashlib
import importlib.util
import os
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch, Mock

spec = importlib.util.spec_from_file_location("winpub", Path(__file__).resolve().parents[1] / "tools/windows_release.py")
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)


class WindowsRelease(unittest.TestCase):
    def setUp(self):
        self.v = "1.12.3"
        self.tag = "v" + self.v
        self.commit = "a" * 40
        self.refs = [{"ref": "refs/tags/" + self.tag}]
        self.data = "".join("b" * 64 + "  " + n + "\n" for n in w.names(self.v)[:2]).encode()
        self.assets = [dict(name=n, id=i, state="uploaded", size=100, digest="sha256:" + "b"*64)
                       for i, n in enumerate(w.names(self.v))]
        self.assets[2]["digest"] = "sha256:" + hashlib.sha256(self.data).hexdigest()
        self.release = dict(tag_name=self.tag, draft=False, prerelease=False, assets=self.assets)
        self.routes = {"git/matching-refs/tags/" + self.tag: self.refs,
                       "commits/" + self.tag: {"sha": self.commit},
                       "releases/tags/" + self.tag: self.release, "releases/assets/2": self.data}
        self.api = self.enterContext(patch.object(w, "api", side_effect=lambda path, **kw: self.routes[path]))
        self.call = self.enterContext(patch.object(subprocess, "run"))
        self.enterContext(patch.dict(os.environ, GITHUB_EVENT_NAME="push"))
        self.enterContext(patch.object(w.time, "sleep"))
        self.enterContext(patch.object(Path, "is_file", return_value=True))

    def test_exact_release_skipped(self):
        w.run(self.v, self.commit, False)
        self.call.assert_not_called()

    def test_wrong_tag_target(self):
        with self.assertRaisesRegex(RuntimeError, "points to"):
            w.run(self.v, "f"*40, False)
        self.call.assert_not_called()

    def test_bad_release(self):
        for key in ("draft", "prerelease"):
            self.release[key] = True
            with self.assertRaises(RuntimeError):
                w.run(self.v, self.commit, False)
            self.release[key] = False
        self.call.assert_not_called()

    def test_incomplete(self):
        self.assets.pop()
        with self.assertRaisesRegex(RuntimeError, "incomplete"):
            w.run(self.v, self.commit, False)
        self.call.assert_not_called()

    def test_bad_digest(self):
        for asset in self.assets:
            old = asset["digest"]
            asset["digest"] = "sha256:" + "c"*64
            with self.assertRaisesRegex(RuntimeError, "digest"):
                w.run(self.v, self.commit, False)
            asset["digest"] = old
        self.call.assert_not_called()

    def test_audit_cannot_publish(self):
        self.refs.clear()
        with self.assertRaisesRegex(RuntimeError, "Audit only"):
            w.run(self.v, self.commit, True)
        self.call.assert_not_called()

    def test_api_failure_cannot_publish(self):
        self.api.side_effect = subprocess.CalledProcessError(1, "gh")
        with self.assertRaises(subprocess.CalledProcessError):
            w.run(self.v, self.commit, False)
        self.call.assert_not_called()

    def test_creation_and_concurrent_manual_publication(self):
        for exit_code in (0, 1):
            self.refs[:] = [{"ref": "refs/tags/" + self.tag + "0"}]
            def create(args):
                self.assertEqual(args[:4], ["gh", "release", "create", self.tag])
                self.assertEqual(args[args.index("--target")+1], self.commit)
                self.assertNotIn("--clobber", args)
                for name in w.names(self.v):
                    self.assertIn(str(Path("packages") / name), args)
                self.refs.append({"ref": "refs/tags/" + self.tag})
                return Mock(returncode=exit_code)
            self.call.side_effect = create
            w.run(self.v, self.commit, False)
        self.assertEqual(self.call.call_count, 2)

    def test_unexplained_create_failure(self):
        self.refs.clear()
        self.call.return_value.returncode = 1
        with self.assertRaisesRegex(RuntimeError, "No verified release"):
            w.run(self.v, self.commit, False)
        self.call.assert_called_once()

    def test_dispatch_on_descendant(self):
        os.environ["GITHUB_EVENT_NAME"] = "workflow_dispatch"
        with patch.object(subprocess, "check_output", return_value=self.v.encode()):
            w.run(self.v, "d"*40, False)
        self.call.assert_called_once_with(["git", "merge-base", "--is-ancestor", self.commit, "d"*40], check=True)


if __name__ == "__main__":
    unittest.main()
