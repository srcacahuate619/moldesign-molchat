"""Build the TinyASR library that the sidecar loads through its C API.

    python scripts/build_tinyasr_dll.py --fuente <clon de dkaraush/tinyasr> [--destino DIR]

Upstream builds a static library only. This script adds ``cdylib`` to the crate types of the
clone, builds it, and writes next to the library:

    tinyasr.dll / libtinyasr.so / libtinyasr.dylib   the library for this platform
    <library>.sha256       its hash; the sidecar refuses to load a library that differs
    tinyasr.LICENSE        Apache-2.0, as its redistribution requires
    tinyasr.build.json     upstream repository, commit, rustc version and hashes

The clone must sit at the pinned commit with no other change. ``--permitir-otro-commit``
lifts the pin for development and is recorded in the build file.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

REPOSITORIO = "https://github.com/dkaraush/tinyasr"
COMMIT = "82df8aaa266baacd80f54f80459028dd24e55b31"
CRATE_TYPES_UPSTREAM = 'crate-type = ["rlib", "staticlib"]'
CRATE_TYPES_CON_CDYLIB = 'crate-type = ["rlib", "staticlib", "cdylib"]'


def native_library_name(platform: str | None = None) -> str:
    target = platform or sys.platform
    if target == "win32":
        return "tinyasr.dll"
    if target == "darwin":
        return "libtinyasr.dylib"
    return "libtinyasr.so"


LIBRARY = native_library_name()


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def run(args: list[str], cwd: Path) -> str:
    result = subprocess.run(args, cwd=cwd, capture_output=True, text=True, encoding="utf-8",
                            errors="replace")
    if result.returncode != 0:
        sys.stdout.write(result.stdout)
        sys.stderr.write(result.stderr)
        raise SystemExit(f"falló: {' '.join(args)}")
    return (result.stdout + result.stderr).strip()


def changed_paths(source: Path) -> list[str]:
    """Paths with uncommitted changes. Porcelain lines start with two status characters, so the
    output is never stripped: doing so would eat the leading space of an unstaged change."""
    result = subprocess.run(["git", "status", "--porcelain"], cwd=source, capture_output=True,
                            text=True, encoding="utf-8", errors="replace", check=True)
    return [line[3:].strip() for line in result.stdout.splitlines() if line.strip()]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--fuente", required=True, type=Path,
                        help="clon de dkaraush/tinyasr (sólo necesita src/, include/ y Cargo.toml)")
    parser.add_argument("--destino", type=Path,
                        default=Path.home() / ".molchat" / "tinyasr",
                        help="donde dejar la biblioteca (por defecto ~/.molchat/tinyasr)")
    parser.add_argument("--permitir-otro-commit", action="store_true",
                        help="desarrollo: construir aunque el clon no esté en el commit fijado")
    args = parser.parse_args()

    source = args.fuente.resolve()
    if not (source / "Cargo.toml").is_file() or not (source / "src" / "ffi.rs").is_file():
        raise SystemExit(f"{source} no parece un clon de tinyasr (faltan Cargo.toml o src/ffi.rs)")
    head = run(["git", "rev-parse", "HEAD"], source)
    if head != COMMIT and not args.permitir_otro_commit:
        raise SystemExit(
            f"el clon está en {head[:12]} y el commit fijado es {COMMIT[:12]}; "
            "usa --permitir-otro-commit sólo para desarrollo"
        )

    cargo_toml = source / "Cargo.toml"
    text = cargo_toml.read_text(encoding="utf-8")
    if CRATE_TYPES_CON_CDYLIB not in text:
        if CRATE_TYPES_UPSTREAM not in text:
            raise SystemExit("Cargo.toml ya no declara crate-type = [\"rlib\", \"staticlib\"]: "
                             "revisa el cambio de API antes de construir")
        cargo_toml.write_text(text.replace(CRATE_TYPES_UPSTREAM, CRATE_TYPES_CON_CDYLIB, 1),
                              encoding="utf-8")
    cambios = [path for path in changed_paths(source)
               if not path.startswith(("Cargo.lock", "target/"))]
    ajenos = [path for path in cambios if path != "Cargo.toml"]
    if ajenos:
        raise SystemExit("el clon tiene cambios ajenos al parche de crate-type: "
                         + ", ".join(ajenos))

    print(f"construyendo tinyasr {head[:12]} con c-api + cdylib …", flush=True)
    print(run(["cargo", "build", "--release", "--features", "c-api"], source).splitlines()[-1])
    built = source / "target" / "release" / LIBRARY
    if not built.is_file():
        raise SystemExit(f"cargo terminó sin producir {built}")
    rustc = run(["rustc", "--version"], source)

    args.destino.mkdir(parents=True, exist_ok=True)
    library = args.destino / LIBRARY
    temporary = args.destino / (LIBRARY + ".tmp")
    shutil.copyfile(built, temporary)
    shutil.copymode(built, temporary)
    temporary.replace(library)
    digest = sha256_file(library)
    (args.destino / (LIBRARY + ".sha256")).write_text(f"{digest}  {LIBRARY}\n", encoding="utf-8")
    shutil.copyfile(source / "LICENSE", args.destino / "tinyasr.LICENSE")
    build = {
        "repositorio": REPOSITORIO,
        "commit": head,
        "commit_fijado": COMMIT,
        "otro_commit_permitido": bool(args.permitir_otro_commit and head != COMMIT),
        "plataforma": sys.platform,
        "rustc": rustc,
        "features": ["c-api"],
        "parche": {"Cargo.toml": f'{CRATE_TYPES_UPSTREAM} -> {CRATE_TYPES_CON_CDYLIB}'},
        "sha256": {
            LIBRARY: digest,
            "include/tinyasr.h": sha256_file(source / "include" / "tinyasr.h"),
            "src/ffi.rs": sha256_file(source / "src" / "ffi.rs"),
        },
    }
    (args.destino / "tinyasr.build.json").write_text(
        json.dumps(build, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    version = subprocess.run(
        [sys.executable, "-c",
         "import ctypes,sys; lib=ctypes.CDLL(sys.argv[1]); lib.tinyasr_version.restype=ctypes.c_uint32;"
         "print(lib.tinyasr_version())", str(library)],
        capture_output=True, text=True)
    print(f"{library}  ({library.stat().st_size} bytes)")
    print(f"sha256 {digest}")
    print(f"tinyasr_version {version.stdout.strip() or 'no se pudo leer: ' + version.stderr.strip()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
