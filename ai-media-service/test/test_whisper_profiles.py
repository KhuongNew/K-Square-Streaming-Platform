from __future__ import annotations

import sys
from pathlib import Path

import pytest


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.orchestration.whisper_profiles import (  # noqa: E402
    DEFAULT_WHISPER_PROFILE,
    expand_profile_names,
    get_whisper_profile,
    profile_names,
)


def test_profile_registry_contains_expected_profiles() -> None:
    assert profile_names() == [
        "lyrics_vad_off",
        "lyrics_vad_soft",
        "lyrics_context",
    ]
    assert DEFAULT_WHISPER_PROFILE == "lyrics_vad_off"


def test_get_profile_returns_defensive_config_copy() -> None:
    profile = get_whisper_profile("lyrics_vad_soft")
    config = profile.to_dict()
    config["vad_parameters"]["speech_pad_ms"] = 999

    fresh = get_whisper_profile("lyrics_vad_soft").to_dict()

    assert fresh["vad_parameters"]["speech_pad_ms"] == 400


def test_unknown_profile_raises_controlled_error() -> None:
    with pytest.raises(ValueError, match="Unknown Whisper profile"):
        get_whisper_profile("missing")


def test_profile_all_expands_deterministically() -> None:
    profiles = expand_profile_names(["all"])

    assert [profile.name for profile in profiles] == profile_names()


def test_duplicate_profile_inputs_are_deduplicated_in_order() -> None:
    profiles = expand_profile_names(
        ["lyrics_context", "lyrics_vad_off,lyrics_context", "lyrics_vad_soft"]
    )

    assert [profile.name for profile in profiles] == [
        "lyrics_context",
        "lyrics_vad_off",
        "lyrics_vad_soft",
    ]


def test_default_profile_expands_to_vad_off() -> None:
    profiles = expand_profile_names(None)

    assert [profile.name for profile in profiles] == ["lyrics_vad_off"]
