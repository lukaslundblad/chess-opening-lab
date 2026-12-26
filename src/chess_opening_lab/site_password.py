"""The Site Password that opens the Player's website (see docs/adr/0016).

Only its hash is kept, in `login.json` on the private `data` branch. The report command puts the
hash in the Worker's config, and proves with it that the nightly job may read the Saved Openings.
"""

from __future__ import annotations

import hashlib
import json
import re
import secrets
from pathlib import Path

# No characters that look alike (0 and o, 1 and l). The Worker ignores capitals and dashes.
LETTERS = "abcdefghijkmnpqrstuvwxyz23456789"
GROUPS = 4
GROUP_LENGTH = 5


def password_hash(password: str) -> str:
    """The same as `hashOf` in worker.mjs."""
    typed = re.sub(r"[^a-z0-9]", "", password.lower())
    return hashlib.sha256(typed.encode()).hexdigest()


def set_password(data: Path) -> str:
    """Make a new Site Password, keep its hash in `data` and return it. It is always random and
    long, because a fast hash and a site without a limit on guesses are only safe with that."""
    groups = ("".join(secrets.choice(LETTERS) for _ in range(GROUP_LENGTH)) for _ in range(GROUPS))
    password = "-".join(groups)
    content = json.dumps({"password_hash": password_hash(password)}, indent=2) + "\n"
    (data / "login.json").write_text(content, encoding="utf-8")
    return password


def stored_hash(data: Path) -> str:
    """The hash of the Site Password, or "" if the website has none. A file that can't be read
    is an error, so a mistake in it never opens the website."""
    path = data / "login.json"
    if not path.exists():
        return ""
    stored = str(json.loads(path.read_text(encoding="utf-8"))["password_hash"])
    if not re.fullmatch(r"[0-9a-f]{64}", stored):
        raise ValueError(f"{path} has no valid password_hash.")
    return stored
