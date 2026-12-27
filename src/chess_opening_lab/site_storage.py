"""Reading what the Player stored on the website, from the nightly job."""

from __future__ import annotations

import sys
from typing import Any

import httpx


def read_site(site: str, path: str, password_hash: str = "") -> dict[str, Any] | None:
    """An answer of the website's own storage, or None when it can't be reached. The hash of the
    Site Password is what the website lets the nightly job in with."""
    headers = {"authorization": f"Bearer {password_hash}"} if password_hash else {}
    try:
        response = httpx.get(f"{site}/api/{path}", headers=headers, timeout=20)
        response.raise_for_status()
        answer = response.json()
        if not isinstance(answer, dict):
            raise ValueError("not what was asked for")
    except (httpx.HTTPError, ValueError) as error:
        print(f"Went on without {path} from the website: {error}", file=sys.stderr)
        return None
    return answer
