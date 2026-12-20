"""
One-time setup: download MediaPipe FaceMesh models for offline use,
copy IR files from the S3 pack, copy production JS files from client/,
and generate data/schedule.json for 24 participants.

Run once before first use, or when assets are missing.
Requires internet access for MediaPipe download.

Usage:  python setup_assets.py [--skip-mediapipe]
"""

import hashlib
import itertools
import json
import os
import pathlib
import shutil
import sys
import urllib.request

HERE = pathlib.Path(__file__).parent
REPO = HERE.parent
S3   = REPO.parent / "S3_Claude_Pack" / "out"
APP  = HERE / "app"
DATA = HERE / "data"
MEDIAPIPE_DIR = APP / "assets" / "mediapipe"
AUDIO_DIR = APP / "assets" / "audio"
JS_DIR = APP / "js"

MEDIAPIPE_VERSION = "0.4.1633559619"
MEDIAPIPE_FILES = [
    "face_mesh.js", "face_mesh.binarypb",
    "face_mesh_solution_packed_assets_loader.js", "face_mesh_solution_packed_assets.data",
    "face_mesh_solution_simd_wasm_bin.js", "face_mesh_solution_simd_wasm_bin.data",
    "face_mesh_solution_simd_wasm_bin.wasm", "face_mesh_solution_wasm_bin.js",
    "face_mesh_solution_wasm_bin.wasm",
]
BUNDLE_HASH = "a65c9a7509560f29e574c026dc6a667d2154617eb3ba0c287db02350de0c116f"

CONDITIONS = ["A", "B", "C"]
CLIP_ORDERS = ["ABC", "BCA", "CAB"]


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def download_mediapipe(skip=False):
    MEDIAPIPE_DIR.mkdir(parents=True, exist_ok=True)
    if skip:
        print("[mediapipe] Skipped (--skip-mediapipe).")
        return

    import tarfile
    archive = MEDIAPIPE_DIR / "face_mesh.tgz"
    if not archive.exists() or sha256(archive) != BUNDLE_HASH:
        url = f"https://registry.npmjs.org/@mediapipe/face_mesh/-/face_mesh-{MEDIAPIPE_VERSION}.tgz"
        urllib.request.urlretrieve(url, archive)
    if sha256(archive) != BUNDLE_HASH:
        raise ValueError("Unexpected FaceMesh archive checksum")
    with tarfile.open(archive, "r:gz") as bundle:
        for name in MEDIAPIPE_FILES:
            (MEDIAPIPE_DIR / name).write_bytes(bundle.extractfile("package/" + name).read())
    (MEDIAPIPE_DIR / "READY").write_text(BUNDLE_HASH)


def copy_ir_files():
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    for ir in ["ir_40ms.wav", "ir_80ms.wav"]:
        src = S3 / ir
        dst = APP / "assets" / ir
        if not src.exists():
            print(f"  [warn] {ir} not found in S3 pack: {src}")
            continue
        shutil.copy2(src, dst)
        h = sha256(dst)
        print(f"  [ir] {ir} -> {dst.name}  sha256={h[:16]}...")
    # Update manifest with ir_40ms.wav hash
    manifest_path = DATA / "manifest.json"
    if manifest_path.exists() and (APP / "assets" / "ir_40ms.wav").exists():
        with open(manifest_path, encoding="utf-8") as f:
            manifest = json.load(f)
        manifest["ir"]["hash_sha256"] = sha256(APP / "assets" / "ir_40ms.wav")
        with open(manifest_path, "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=2)
        print(f"  [manifest] ir hash updated")


def copy_js_files():
    client = REPO / "client"
    files = [
        ("landmark-to-yaw.js", False),
        ("spatial-audio.js", False),
        ("camera-head-tracker.js", True),   # needs local-path patch
    ]
    for fname, patch in files:
        src = client / fname
        dst = JS_DIR / fname
        if not src.exists():
            print(f"  [warn] {fname} not found in client/")
            continue
        text = src.read_text(encoding="utf-8")
        if patch:
            # Patch CDN URL to local path for offline operation
            cdn = f"https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh@{MEDIAPIPE_VERSION}/"
            text = text.replace(
                f"`{cdn}${{file}}`",
                "`/assets/mediapipe/${file}`"
            )
        dst.write_text(text, encoding="utf-8")
        print(f"  [js] {fname}{'  (patched)' if patch else ''}")


def generate_schedule(n=24):
    mode_orders = list(itertools.permutations(CONDITIONS))  # 6 orders
    schedule = []
    for i in range(n):
        mo = "".join(mode_orders[i % len(mode_orders)])
        # Advance clip rotation every 6 participants for balance
        co = CLIP_ORDERS[(i // 6) % 3]
        code = f"P{(i + 1):02d}"
        schedule.append({
            "participant": i + 1,
            "code": code,
            "mode_order": mo,
            "clip_order": co,
            "rounds": [
                {"round": j + 1, "mode": mo[j], "clip": co[j]}
                for j in range(3)
            ],
        })
    out = DATA / "schedule.json"
    with open(out, "w") as f:
        json.dump({"schema_version": "1.0", "n_participants": n,
                   "fixture": True, "participants": schedule}, f, indent=2)
    print(f"  [schedule] {n} participants -> {out.name}")


def copy_scripts():
    src = S3 / "conversation_scripts.json"
    dst = DATA / "scripts.json"
    if src.exists():
        shutil.copy2(src, dst)
        print(f"  [scripts] copied from S3 pack")
    else:
        print(f"  [warn] conversation_scripts.json not found in S3 pack")


def main():
    skip_mp = "--skip-mediapipe" in sys.argv

    print("\n=== setup_assets.py ===\n")

    print("[1] MediaPipe FaceMesh models")
    download_mediapipe(skip=skip_mp)

    print("\n[2] IR WAV files")
    if not (APP / "assets" / "ir_40ms.wav").exists(): copy_ir_files()

    print("\n[3] Production JS files")
    copy_js_files()

    print("\n[4] Participant schedule (N=24)")
    if not (DATA / "schedule.json").exists(): generate_schedule(24)

    print("\n[5] Conversation scripts")
    if not (DATA / "scripts.json").exists(): copy_scripts()

    print("\nSetup complete.")
    print(f"  Participant : http://127.0.0.1:7373")
    print(f"  Facilitator : http://127.0.0.1:7373/facilitator.html")
    print(f"  Next step   : python generate_stimuli.py\n")


if __name__ == "__main__":
    main()
