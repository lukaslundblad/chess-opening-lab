"""The script that copies the code to the public repository, run against local ones."""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

import pytest

from chess_opening_lab.site import SITE_URL

ROOT = Path(__file__).parent.parent
SCRIPT = ROOT / ".github" / "scripts" / "publish-code.sh"
PLAYER = ("The Player", "1+player@users.noreply.github.com")


def git(repo: Path, *args: str, author: tuple[str, str] = PLAYER) -> str:
    names = {
        f"GIT_{who}_{what}": value
        for who in ("AUTHOR", "COMMITTER")
        for what, value in zip(("NAME", "EMAIL"), author, strict=True)
    }
    return subprocess.run(
        ["git", *args],
        cwd=repo,
        env=os.environ | names,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


def publish(repo: Path, target: Path | str) -> subprocess.CompletedProcess[str]:
    return subprocess.run([SCRIPT, str(target)], cwd=repo, capture_output=True, text=True)


def commit(
    repo: Path, files: dict[str, str], message: str, author: tuple[str, str] = PLAYER
) -> None:
    for name, text in files.items():
        path = repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    git(repo, "add", "--all", "--force")
    git(repo, "commit", "-m", message, author=author)


@pytest.fixture
def private(tmp_path: Path) -> Path:
    repo = tmp_path / "private"
    repo.mkdir()
    git(repo, "init", "--initial-branch=main")
    commit(repo, {"README.md": "a real name", "src/old.py": "old"}, "Old commit (#1)")
    (repo / "src" / "old.py").unlink()
    commit(repo, {"README.md": "one"}, "Say one (#2)\n\nClaude-Session: https://example.com/x")
    return repo


@pytest.fixture
def public(tmp_path: Path) -> Path:
    repo = tmp_path / "public.git"
    repo.mkdir()
    git(repo, "init", "--bare", "--initial-branch=main")
    return repo


def test_the_first_copy_has_the_code_but_no_history(private: Path, public: Path) -> None:
    result = publish(private, public)
    assert result.returncode == 0, result.stderr
    assert git(public, "log", "--format=%B", "main") == "First public version"
    assert git(public, "rev-parse", "main^{tree}") == git(private, "rev-parse", "main^{tree}")
    objects = git(public, "cat-file", "--batch-all-objects", "--batch-check")
    old = git(private, "rev-parse", "main~1:README.md")
    assert old not in objects


def test_a_later_copy_adds_one_commit_with_the_subject_and_author(
    private: Path, public: Path, tmp_path: Path
) -> None:
    publish(private, public)
    commit(
        private,
        {"README.md": "two"},
        "Say two (#3)\n\nPrivate words.\n\nClaude-Session: https://example.com/x\n\n"
        "Co-authored-by: Claude <noreply@anthropic.com>",
    )
    # The workflow has only the newest commit.
    shallow = tmp_path / "shallow"
    git(tmp_path, "clone", "--depth=1", private.as_uri(), str(shallow))
    result = publish(shallow, public.as_uri())
    assert result.returncode == 0, result.stderr
    assert git(public, "log", "-1", "--format=%an <%ae>%n%B", "main") == (
        "The Player <1+player@users.noreply.github.com>\n"
        "Say two\n\nCo-authored-by: Claude <noreply@anthropic.com>"
    )
    assert git(public, "rev-list", "--count", "main") == "2"
    assert git(public, "show", "main:README.md") == "two"


def test_the_same_code_is_not_copied_twice(private: Path, public: Path) -> None:
    publish(private, public)
    assert "already has this code" in publish(private, public).stdout
    assert git(public, "rev-list", "--count", "main") == "1"


@pytest.mark.parametrize(
    "path", ["games/player/2026-01.jsonl", "login.json", "src/login.json", "demo/wrangler.jsonc"]
)
def test_private_files_stop_the_copy(private: Path, public: Path, path: str) -> None:
    commit(private, {path: "{}"}, "Add a file")
    result = publish(private, public)
    assert result.returncode == 1
    assert "Not published" in result.stderr
    assert git(public, "for-each-ref") == ""


def test_the_private_block_of_the_readme_is_left_out(private: Path, public: Path) -> None:
    text = "Demo\n\n<!-- private -->\nsecret address\n<!-- /private -->\n\nMore\n"
    commit(private, {"README.md": text, "src/new.py": "new"}, "Add a link")
    result = publish(private, public)
    assert result.returncode == 0, result.stderr
    assert git(public, "show", "main:README.md") == "Demo\n\nMore"
    assert git(public, "show", "main:src/new.py") == "new"
    objects = git(public, "cat-file", "--batch-all-objects", "--batch-check")
    assert git(private, "rev-parse", "main:README.md") not in objects
    assert "already has this code" in publish(private, public).stdout


@pytest.mark.parametrize(
    "text",
    [
        "<!-- private -->\nsecret\n",
        "secret\n<!-- /private -->\n",
        "<!--private-->\nsecret\n<!-- /private -->\n",
        "  <!-- private -->\nsecret\n<!-- /private -->\n",
        "<!-- /private -->\nsecret\n<!-- private -->\n",
        "<!-- Private -->\nsecret\n<!-- /Private -->\n",
    ],
)
def test_a_broken_private_block_stops_the_copy(private: Path, public: Path, text: str) -> None:
    commit(private, {"README.md": text}, "Add a link")
    result = publish(private, public)
    assert result.returncode == 1
    assert "private block" in result.stderr
    assert git(public, "for-each-ref") == ""


def test_a_commit_made_in_the_public_repository_is_not_overwritten(
    private: Path, public: Path, tmp_path: Path
) -> None:
    publish(private, public)
    other = tmp_path / "other"
    git(tmp_path, "clone", str(public), str(other))
    commit(other, {"README.md": "from someone else"}, "Suggest a change")
    git(other, "push", "origin", "main")
    commit(private, {"README.md": "two"}, "Say two")
    result = publish(private, public)
    assert result.returncode == 1
    assert "wasn't made here" in result.stderr
    assert git(public, "show", "main:README.md") == "from someone else"


def test_a_private_email_address_is_not_published(private: Path, public: Path) -> None:
    commit(private, {"README.md": "two"}, "Say two", author=("Someone", "someone@example.com"))
    publish(private, public)
    assert "example.com" not in git(public, "log", "--format=%an %ae %cn %ce", "main")


def test_a_repository_that_cannot_be_read_is_an_error(private: Path, tmp_path: Path) -> None:
    result = publish(private, tmp_path / "missing.git")
    assert result.returncode == 1
    assert "can't be read" in result.stderr


def test_everything_in_this_repository_may_be_public() -> None:
    result = subprocess.run([SCRIPT, "--check"], cwd=ROOT, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr


def test_the_public_readme_does_not_link_the_players_own_website(
    public: Path, tmp_path: Path
) -> None:
    copy = tmp_path / "copy"
    git(tmp_path, "clone", "--depth=1", ROOT.as_uri(), str(copy))
    result = publish(copy, public)
    assert result.returncode == 0, result.stderr
    readme = git(public, "show", "main:README.md")
    assert "Try the demo" in readme
    assert SITE_URL not in readme
    assert "<!-- " not in readme
