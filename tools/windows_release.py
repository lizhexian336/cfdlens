"""Create one Windows release per version. Never replace an asset or move a tag."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def version():
    value = Path("desktop/VERSION").read_text("utf8").strip()
    require(re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", value),
            "Expected a numeric desktop version X.Y.Z")
    return value


def names(v):
    stem = f"CFDLens-Desktop-{v}-win-x64"
    return [stem + "-Extract.exe", stem + ".zip", "SHA256SUMS.txt"]


def api(route, binary=False):
    args = ["gh", "api", "repos/{owner}/{repo}/" + route]
    if binary:
        return subprocess.check_output(args + ["-H", "Accept: application/octet-stream"])
    return json.loads(subprocess.check_output(args))


def inspect(v, commit, audit=False):
    tag = "v" + v
    refs = api("git/matching-refs/tags/" + tag)
    require(isinstance(refs, list), "Invalid tag response")
    if not any(item["ref"] == "refs/tags/" + tag for item in refs):
        return False
    actual = api("commits/" + tag)["sha"]
    if audit:
        subprocess.run(["git", "merge-base", "--is-ancestor", actual, commit], check=True)
        saved = subprocess.check_output(["git", "show", actual + ":desktop/VERSION"])
        require(saved.decode().strip() == v, "Tag points to a different desktop version")
    else:
        require(actual == commit, f"{tag} points to {actual}, expected {commit}. Bump desktop/VERSION.")
    release = api("releases/tags/" + tag)
    require(release["tag_name"] == tag and not release["draft"] and not release["prerelease"],
            f"{tag} is not a published stable release. Inspect it manually.")
    assets = {a["name"]: a for a in release["assets"]}
    exe, archive, manifest = names(v)
    for name in names(v):
        a = assets.get(name)
        require(a and a["state"] == "uploaded" and a["size"] > 0, "Missing or incomplete: " + name)
    data = api("releases/assets/" + str(assets[manifest]["id"]), binary=True)
    require(assets[manifest]["digest"] == "sha256:" + hashlib.sha256(data).hexdigest(),
            "SHA256SUMS.txt digest mismatch")
    rows = [line.split() for line in data.decode("utf8").splitlines() if line.strip()]
    require(len(rows) == 2 and all(len(row) == 2 for row in rows), "Malformed SHA256SUMS.txt")
    hashes = {name: digest for digest, name in rows}
    for name in [exe, archive]:
        h = hashes.get(name, "")
        require(re.fullmatch("[a-f0-9]{64}", h) and assets[name]["digest"] == "sha256:" + h,
                "Published digest mismatch: " + name)
    print(f"Verified {tag} at {actual} and all three assets. No overwrite.")
    return True


def run(v, commit, audit):
    # Dispatch on a later main commit can verify an existing ancestor release.
    if inspect(v, commit, audit or os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"):
        return
    require(not audit, "Audit only: no published version found")
    files = [str(Path("packages") / name) for name in names(v)]
    require(all(Path(f).is_file() for f in files), "Missing local Windows package")
    result = subprocess.run(["gh", "release", "create", "v" + v, *files,
                             "--target", commit, "--title", f"CFDLens Desktop v{v} for Windows x64",
                             "--notes-file", "desktop/Release.md", "--latest"])
    # A manual publisher may have won between inspection and creation.
    # A non-zero exit alone never proves that another publisher succeeded.
    for delay in (0, 3, 8):
        time.sleep(delay)
        if inspect(v, commit):
            return
    raise RuntimeError(f"No verified release after gh exit {result.returncode}. Check drafts and permissions.")


if __name__ == "__main__":
    v = version()
    before = os.environ.get("BEFORE_SHA")
    audit = False
    if os.environ.get("GITHUB_EVENT_NAME") == "push":
        require(before and re.fullmatch("[a-f0-9]{40}", before), "Missing previous commit")
        previous = subprocess.check_output(["git", "show", before + ":desktop/VERSION"])
        audit = previous.decode().strip() == v
    try:
        run(v, os.environ["GITHUB_SHA"], audit)
    except (RuntimeError, subprocess.CalledProcessError) as error:
        sys.exit(f"Windows release v{v} stopped without replacing existing files: {error}")
