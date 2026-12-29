"""Checks on the nightly workflow's steps, read as text (the project has no YAML parser)."""

from __future__ import annotations

from pathlib import Path

NIGHTLY = Path(__file__).parent.parent / ".github" / "workflows" / "nightly.yml"
SITE_ONLY = "if: ${{ !inputs.site_only }}"


def steps() -> list[tuple[str | None, str]]:
    """Each step's `if:` condition (if any) and its `run:` command, with folded lines joined."""
    found = []
    lines = NIGHTLY.read_text().splitlines()
    for i, line in enumerate(lines):
        if "run:" not in line:
            continue
        command = line.split("run:", 1)[1].strip()
        if command in (">-", "|"):
            indent = len(lines[i + 1]) - len(lines[i + 1].lstrip())
            body = []
            for following in lines[i + 1 :]:
                if following.strip() and len(following) - len(following.lstrip()) < indent:
                    break
                body.append(following.strip())
            command = " ".join(body).strip()
        previous = lines[i - 1].strip().removeprefix("- ")
        found.append((previous if previous.startswith("if:") else None, command))
    return found


def step(command: str) -> tuple[str | None, str]:
    for condition, run in steps():
        if command in run:
            return condition, run
    raise AssertionError(f"no step runs {command!r}")


def step_condition(command: str) -> str | None:
    """The `if:` line of the step whose `run:` holds `command`, if it has one."""
    return step(command)[0]


def test_a_site_only_run_skips_syncing_and_analysing() -> None:
    assert step_condition("chess-opening-lab --data data-branch sync") == SITE_ONLY
    assert step_condition("chess-opening-lab --data data-branch analyse") == SITE_ONLY


def test_a_site_only_run_still_rebuilds_the_report() -> None:
    assert step_condition("chess-opening-lab --data data-branch report") == (
        "if: ${{ !cancelled() }}"
    )
    assert "site_only:" in NIGHTLY.read_text()


def test_a_quick_run_from_the_fetch_button_keeps_analysis_and_study_pages_short() -> None:
    assert "quick:" in NIGHTLY.read_text()
    _, analyse = step("chess-opening-lab --data data-branch analyse")
    assert "--max-minutes ${{ inputs.quick && '8' || '240' }}" in analyse
    _, report = step("chess-opening-lab --data data-branch report")
    assert "--study-minutes ${{ inputs.quick && '2' || '45' }}" in report


def test_the_newest_games_are_judged_before_the_report_and_a_failure_is_no_problem() -> None:
    _, command = step("chess-opening-lab --data data-branch walkthroughs")
    assert "--max-minutes ${{ inputs.quick && '3' || '20' }}" in command
    text = NIGHTLY.read_text()
    before = text[: text.index("data-branch walkthroughs")]
    assert "!inputs.site_only }}\n        continue-on-error: true" in before[-160:]
    assert "data-branch analyse" in before
    assert "data-branch report" not in before


def test_the_nightly_job_runs_only_in_the_players_own_repository() -> None:
    from chess_opening_lab.site import REPOSITORY

    job = NIGHTLY.read_text().split("\n  update:\n", 1)[1].split("    steps:", 1)[0]
    assert f"    if: github.repository == '{REPOSITORY}'\n" in job


def test_the_demo_is_only_published_from_a_public_repository_and_without_secrets() -> None:
    text = NIGHTLY.with_name("demo.yml").read_text()
    assert "if: ${{ !github.event.repository.private }}" in text
    assert "${{ secrets" not in text
    assert "contents: write" not in text


def test_the_code_is_only_published_from_the_players_own_repository() -> None:
    from chess_opening_lab.site import REPOSITORY

    text = NIGHTLY.with_name("publish-code.yml").read_text()
    assert f"    if: github.repository == '{REPOSITORY}'\n" in text
    assert f"PUBLIC_REPOSITORY: {REPOSITORY}\n" not in text
    # Otherwise a run started from another branch, or an old one again, would publish its code.
    assert "          ref: main\n" in text


def test_a_quick_run_looks_for_top_games_only_shortly_and_a_failure_is_no_problem() -> None:
    _, command = step("chess-opening-lab --data data-branch top-games")
    assert "--max-minutes ${{ inputs.quick && '2' || '20' }}" in command
    text = NIGHTLY.read_text()
    assert "continue-on-error: true" in text[: text.index("data-branch top-games")][-120:]
