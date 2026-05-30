from __future__ import annotations

import argparse
import json
import sys
from typing import Any
from urllib import parse, request
from urllib.error import HTTPError, URLError


DEFAULT_API_URL = "http://127.0.0.1:8000/api/ai-media/lyrics/plan"
DEFAULT_REQUESTED_OUTPUTS = "srt,vtt,lrc,json"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Manual planning-only LRCLib check. The API server must already be running; "
            "this script sends audio_path form data only and never uploads audio."
        )
    )
    parser.add_argument("--api-url", default=DEFAULT_API_URL)
    parser.add_argument("--audio-path", required=True)
    parser.add_argument("--title", required=True)
    parser.add_argument("--artist", default=None)
    parser.add_argument("--requested-outputs", default=DEFAULT_REQUESTED_OUTPUTS)
    parser.add_argument("--timeout", type=float, default=20.0)
    return parser


def build_form_payload(args: argparse.Namespace) -> bytes:
    fields = {
        "audio_path": args.audio_path,
        "title": args.title,
        "requested_outputs": args.requested_outputs,
        "profile": "quality",
    }
    if args.artist:
        fields["artist"] = args.artist
    return parse.urlencode(fields).encode("utf-8")


def call_planning_api(
    *,
    api_url: str,
    payload: bytes,
    timeout: float,
    opener: Any = request.urlopen,
) -> dict[str, Any]:
    http_request = request.Request(
        api_url,
        data=payload,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    with opener(http_request, timeout=timeout) as response:
        body = response.read().decode("utf-8")
    return json.loads(body)


def summarize_response(payload: dict[str, Any]) -> str:
    selected_candidate = payload.get("selected_candidate") or {}
    outputs = payload.get("outputs") or {}
    warnings = payload.get("warnings") or []
    lines = [
        f"selected_route: {payload.get('selected_route')}",
        f"duration_seconds: {payload.get('duration_seconds')}",
        "selected_candidate: "
        f"{selected_candidate.get('artist') or '-'} - {selected_candidate.get('title') or '-'}",
        f"output_keys: {', '.join(sorted(outputs)) if outputs else '-'}",
        f"warnings: {'; '.join(warnings) if warnings else '-'}",
    ]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    payload = build_form_payload(args)

    try:
        response_payload = call_planning_api(
            api_url=args.api_url,
            payload=payload,
            timeout=args.timeout,
        )
    except HTTPError as exc:
        print(f"HTTP error: {exc.code} {exc.reason}", file=sys.stderr)
        return 2
    except URLError as exc:
        print(f"Network error: {exc.reason}", file=sys.stderr)
        return 2
    except json.JSONDecodeError as exc:
        print(f"Invalid JSON response: {exc}", file=sys.stderr)
        return 2

    print(summarize_response(response_payload))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
