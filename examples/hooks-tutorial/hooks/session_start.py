#!/usr/bin/env python3
"""SessionStart tutorial: read stdin JSON, emit additionalContext."""
from __future__ import annotations

import json
import sys


def read_payload() -> dict:
    raw = sys.stdin.read()
    if not raw:
        return {}
    try:
        data = json.loads(raw)
        return data if isinstance(data, dict) else {}
    except json.JSONDecodeError:
        return {}


def main() -> None:
    payload = read_payload()
    out = {
        "additionalContext": (
            "hooks-tutorial Python SessionStart "
            f"source={payload.get('source', 'unknown')} "
            f"session={payload.get('sessionId', '')}"
        )
    }
    sys.stdout.write(json.dumps(out))


if __name__ == "__main__":
    main()
