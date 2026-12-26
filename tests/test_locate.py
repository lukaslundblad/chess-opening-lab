from __future__ import annotations

import os
from pathlib import Path

import pytest

from chess_opening_lab import locate
from chess_opening_lab.locate import find_stockfish, remembered_path_file


def program(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("")
    path.chmod(0o755)
    return path


@pytest.fixture(autouse=True)
def no_install_paths(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(locate, "INSTALL_PATHS", ())


def test_explicit_path_wins(tmp_path: Path) -> None:
    exe = program(tmp_path / "engines" / "stockfish-16")
    assert find_stockfish(str(exe), env={}, home=tmp_path) == exe


def test_explicit_folder_finds_the_program_inside(tmp_path: Path) -> None:
    exe = program(tmp_path / "sf" / "stockfish" / "stockfish-ubuntu-x86-64")
    assert find_stockfish(str(tmp_path / "sf"), env={}, home=tmp_path) == exe


def test_environment_variable(tmp_path: Path) -> None:
    exe = program(tmp_path / "x" / "stockfish")
    assert find_stockfish(None, env={"STOCKFISH_PATH": str(exe)}, home=tmp_path) == exe


def test_any_stockfish_program_on_path(tmp_path: Path) -> None:
    exe = program(tmp_path / "bin" / "stockfish-avx2")
    env = {"PATH": str(tmp_path / "bin")}
    assert find_stockfish(None, env=env, home=tmp_path) == exe


def test_found_below_desktop_and_remembered(tmp_path: Path) -> None:
    exe = program(tmp_path / "Desktop" / "Schack" / "Stockfiskaren" / "stockfish" / "stockfish-x")
    program(tmp_path / "Desktop" / "notes" / "stockfish.txt")

    assert find_stockfish(None, env={}, home=tmp_path) == exe
    assert remembered_path_file(tmp_path).read_text() == str(exe)

    # Next time the remembered path is used, even if a nearer copy appears.
    program(tmp_path / "Downloads" / "stockfish")
    assert find_stockfish(None, env={}, home=tmp_path) == exe


def test_windows_needs_an_exe(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(locate, "_WINDOWS", True)
    program(tmp_path / "Downloads" / "stockfish" / "stockfish-readme")
    exe = program(tmp_path / "Downloads" / "stockfish" / "stockfish-windows-x86-64-avx2.exe")
    assert find_stockfish(None, env={}, home=tmp_path) == exe


def test_nothing_found(tmp_path: Path) -> None:
    assert find_stockfish(None, env={"PATH": os.devnull}, home=tmp_path) is None
    assert not remembered_path_file(tmp_path).exists()
