from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from chess_opening_lab.cli import main
from chess_opening_lab.site_password import password_hash, set_password, stored_hash


def test_a_new_password_is_long_random_and_only_kept_as_a_hash(tmp_path: Path) -> None:
    password = set_password(tmp_path)
    assert re.fullmatch(r"([a-z2-9]{5}-){3}[a-z2-9]{5}", password)
    assert password not in (tmp_path / "login.json").read_text(encoding="utf-8")
    assert stored_hash(tmp_path) == password_hash(password)
    assert set_password(tmp_path) != password


def test_capitals_spaces_and_dashes_dont_count() -> None:
    assert password_hash(" Abcde fghij") == password_hash("abcde-fghij")
    # The same example as in tests/js/worker.test.mjs, so both sides agree.
    assert password_hash("abcde-fghij") == (
        "72399361da6a7754fec986dca5b7cbaf1c810a28ded4abaf56b2106d06cb78b0"
    )


def test_without_a_password_the_site_is_open(tmp_path: Path) -> None:
    assert stored_hash(tmp_path) == ""


@pytest.mark.parametrize("content", ["", "{}", '{"password_hash": ""}'])
def test_a_broken_file_never_opens_the_site(tmp_path: Path, content: str) -> None:
    (tmp_path / "login.json").write_text(content, encoding="utf-8")
    with pytest.raises((ValueError, KeyError)):
        stored_hash(tmp_path)


def test_the_command_prints_the_password(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["--data", str(tmp_path), "password"]) == 0
    password = capsys.readouterr().out.split()[-1]
    stored = json.loads((tmp_path / "login.json").read_text(encoding="utf-8"))
    assert stored == {"password_hash": password_hash(password)}
