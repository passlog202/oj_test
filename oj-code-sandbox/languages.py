"""Trusted toolchain definitions. Request data never provides commands or filenames."""
from dataclasses import dataclass


@dataclass(frozen=True)
class Toolchain:
    source: str
    prepare: str
    command: tuple[str, ...]
    artifact: str | None = None


def native(source, compiler, standard):
    return Toolchain(
        source,
        f'command -v {compiler} >/dev/null && command -v tar >/dev/null || exit 125\n'
        f'{compiler} -std={standard} -O2 -pipe /source/{source} -o /work/program >&2 || exit 42\n'
        'exec tar -cf - -C /work program',
        ("/artifacts/program",),
        "program",
    )


TOOLCHAINS = {
    "java": Toolchain(
        "Main.java",
        'command -v javac >/dev/null && command -v tar >/dev/null || exit 125\n'
        'javac -proc:none -J-Xmx128m -d /work /source/Main.java >&2 || exit 42\n'
        'exec tar -cf - -C /work .',
        ("java", "-XX:+UseSerialGC", "-XX:ActiveProcessorCount=1", "-cp", "/artifacts", "Main"),
        ".class",
    ),
    "python": Toolchain(
        "main.py",
        'exec python3 -I -B -c \'import pathlib, sys;\n'
        'try: '
        'compile(pathlib.Path("/source/main.py").read_bytes(), "main.py", "exec")\n'
        'except (SyntaxError, ValueError): sys.exit(42)\'',
        ("python3", "-I", "-B", "/source/main.py"),
    ),
    "c": native("main.c", "gcc", "c17"),
    "cpp": native("main.cpp", "g++", "c++17"),
    "go": Toolchain(
        "main.go",
        'command -v go >/dev/null && command -v tar >/dev/null || exit 125\n'
        'test -r /opt/oj-go-cache/README || exit 125\n'
        'export GOCACHE=/opt/oj-go-cache GOMAXPROCS=1 GOPATH=/work/go GOENV=off GOTOOLCHAIN=local\n'
        'export GOPROXY=off GOSUMDB=off GOWORK=off CGO_ENABLED=0 GOFLAGS=""\n'
        'go build -p=1 -buildvcs=false -trimpath -ldflags="-s -w" -o /work/program /source/main.go >&2 || exit 42\n'
        'exec tar -cf - -C /work program',
        ("/artifacts/program",),
        "program",
    ),
}
