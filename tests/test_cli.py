from __future__ import annotations

from pathlib import Path

import pytest

from chess_opening_lab.cli import main


def test_analyse_explains_how_to_set_the_token(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.delenv("LICHESS_TOKEN", raising=False)
    assert main(["--data", str(tmp_path), "analyse"]) == 2
    err = capsys.readouterr().err
    assert "lichess.org/account/oauth/token/create" in err
    assert "$env:LICHESS_TOKEN" in err


def test_analyse_explains_missing_stockfish(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("LICHESS_TOKEN", "lip_test")
    code = main(["--data", str(tmp_path), "analyse", "--stockfish", str(tmp_path / "missing")])
    assert code == 2
    assert "stockfishchess.org/download" in capsys.readouterr().err
