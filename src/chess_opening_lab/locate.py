"""Finding the Stockfish program on this computer, so users rarely need to point to it."""

from __future__ import annotations

import os
import shutil
from collections.abc import Iterator, Mapping
from pathlib import Path

# Folders below the home folder where people tend to unzip Stockfish.
HOME_FOLDERS = ("Desktop", "Downloads", "Documents", "OneDrive/Desktop", "OneDrive/Documents")
# How deep to look below each folder: Desktop/Chess/Stockfish/stockfish/stockfish.exe is 4.
SEARCH_DEPTH = 4
# Fixed places that package managers install to.
INSTALL_PATHS = (
    "/usr/games/stockfish",
    "/usr/local/bin/stockfish",
    "/opt/homebrew/bin/stockfish",
    "C:/Program Files/Stockfish",
    "C:/Program Files (x86)/Stockfish",
)


def remembered_path_file(home: Path) -> Path:
    return home / ".chess-opening-lab" / "stockfish-path.txt"


def find_stockfish(
    explicit: str | None,
    env: Mapping[str, str] = os.environ,
    home: Path | None = None,
) -> Path | None:
    """The Stockfish executable to use, or None if none can be found.

    Looks, in order: at `--stockfish`; at STOCKFISH_PATH; at the path remembered from
    an earlier search; on the PATH (any program named stockfish*); in fixed install
    folders; and finally below Desktop, Downloads and Documents. A path found by
    searching is remembered for next time.
    """
    home = home or Path.home()
    if explicit:
        return _usable(Path(explicit)) or _on_path(explicit, env)
    if env.get("STOCKFISH_PATH"):
        return _usable(Path(env["STOCKFISH_PATH"]))

    remembered = remembered_path_file(home)
    if remembered.exists():
        found = _usable(Path(remembered.read_text(encoding="utf-8").strip()))
        if found:
            return found

    found = _search_path_env(env) or _search_installs() or _search_home(home)
    if found:
        remembered.parent.mkdir(parents=True, exist_ok=True)
        remembered.write_text(str(found), encoding="utf-8")
    return found


def _usable(path: Path) -> Path | None:
    if path.is_dir():
        return next(_executables_in(path, depth=2), None)
    return path if path.is_file() and _is_stockfish(path) else None


def _on_path(name: str, env: Mapping[str, str]) -> Path | None:
    # An empty PATH must mean "nowhere", not the real PATH (which `None` would use).
    found = shutil.which(name, path=env.get("PATH", ""))
    return Path(found) if found else None


def _search_path_env(env: Mapping[str, str]) -> Path | None:
    exact = _on_path("stockfish", env)
    if exact:
        return exact
    for folder in env.get("PATH", "").split(os.pathsep):
        if folder and Path(folder).is_dir():
            found = next(_executables_in(Path(folder), depth=0), None)
            if found:
                return found
    return None


def _search_installs() -> Path | None:
    for candidate in INSTALL_PATHS:
        found = _usable(Path(candidate))
        if found:
            return found
    return None


def _search_home(home: Path) -> Path | None:
    for folder in HOME_FOLDERS:
        root = home / folder
        if root.is_dir():
            found = next(_executables_in(root, depth=SEARCH_DEPTH), None)
            if found:
                return found
    return None


def _executables_in(root: Path, depth: int) -> Iterator[Path]:
    """Stockfish executables in `root` and up to `depth` folders below it, shallowest first."""
    level = [root]
    for _ in range(depth + 1):
        next_level = []
        for folder in level:
            try:
                entries = sorted(folder.iterdir())
            except OSError:
                continue
            for entry in entries:
                if entry.is_file() and _is_stockfish(entry):
                    yield entry
                elif entry.is_dir() and not entry.name.startswith("."):
                    next_level.append(entry)
        level = next_level


_WINDOWS = os.name == "nt"
_NOT_PROGRAMS = {".txt", ".md", ".zip", ".gz", ".tar", ".nnue", ".pdf", ".png", ".html"}


def _is_stockfish(path: Path) -> bool:
    name = path.name.lower()
    if not name.startswith("stockfish"):
        return False
    if _WINDOWS:
        return name.endswith(".exe")
    return os.access(path, os.X_OK) and path.suffix.lower() not in _NOT_PROGRAMS
