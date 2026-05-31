from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from types import MappingProxyType
from typing import Any, Mapping


DEFAULT_WHISPER_PROFILE = "lyrics_vad_off"
ALL_PROFILES = "all"


@dataclass(frozen=True)
class WhisperProfile:
    name: str
    config: Mapping[str, Any]

    def to_dict(self) -> dict[str, Any]:
        return deepcopy(dict(self.config))


_PROFILE_ORDER = (
    "lyrics_vad_off",
    "lyrics_vad_soft",
    "lyrics_context",
)

_PROFILES: dict[str, WhisperProfile] = {
    "lyrics_vad_off": WhisperProfile(
        name="lyrics_vad_off",
        config=MappingProxyType(
            {
                "vad_filter": False,
                "word_timestamps": True,
                "beam_size": 5,
                "condition_on_previous_text": False,
            }
        ),
    ),
    "lyrics_vad_soft": WhisperProfile(
        name="lyrics_vad_soft",
        config=MappingProxyType(
            {
                "vad_filter": True,
                "word_timestamps": True,
                "beam_size": 5,
                "condition_on_previous_text": False,
                "vad_parameters": {
                    "min_silence_duration_ms": 700,
                    "speech_pad_ms": 400,
                },
            }
        ),
    ),
    "lyrics_context": WhisperProfile(
        name="lyrics_context",
        config=MappingProxyType(
            {
                "vad_filter": False,
                "word_timestamps": True,
                "beam_size": 5,
                "condition_on_previous_text": True,
            }
        ),
    ),
}


def profile_names() -> list[str]:
    return list(_PROFILE_ORDER)


def get_whisper_profile(name: str) -> WhisperProfile:
    normalized = normalize_profile_name(name)
    try:
        profile = _PROFILES[normalized]
    except KeyError as exc:
        raise ValueError(
            f"Unknown Whisper profile '{name}'. Available profiles: {', '.join(profile_names())}, all"
        ) from exc
    return WhisperProfile(name=profile.name, config=MappingProxyType(profile.to_dict()))


def expand_profile_names(names: list[str] | None) -> list[WhisperProfile]:
    requested = names or [DEFAULT_WHISPER_PROFILE]
    expanded_names: list[str] = []

    for raw_name in requested:
        for piece in raw_name.split(","):
            name = normalize_profile_name(piece)
            if not name:
                continue
            if name == ALL_PROFILES:
                for profile_name in _PROFILE_ORDER:
                    if profile_name not in expanded_names:
                        expanded_names.append(profile_name)
                continue
            if name not in _PROFILES:
                raise ValueError(
                    f"Unknown Whisper profile '{piece}'. Available profiles: {', '.join(profile_names())}, all"
                )
            if name not in expanded_names:
                expanded_names.append(name)

    if not expanded_names:
        expanded_names.append(DEFAULT_WHISPER_PROFILE)
    return [get_whisper_profile(name) for name in expanded_names]


def normalize_profile_name(name: str) -> str:
    return name.strip().casefold()
