from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.lyrics.filename_query import (  # noqa: E402
    EXPLICIT_METADATA_CONFIDENCE,
    FILENAME_QUERY_CONFIDENCE,
    FilenameQueryParser,
    FilenameQueryPolicy,
)


def test_explicit_title_artist_policy_overrides_filename() -> None:
    decision = FilenameQueryPolicy().resolve(
        title="Explicit Song",
        artist="Explicit Artist",
        audio_path="Taylor Swift - Cruel Summer.mp3",
    )

    assert decision.title == "Explicit Song"
    assert decision.artist == "Explicit Artist"
    assert decision.allow_provider_lookup is True
    assert decision.source == "explicit"
    assert decision.confidence == EXPLICIT_METADATA_CONFIDENCE
    assert decision.filename_query is None


def test_junk_filenames_do_not_allow_provider_lookup() -> None:
    policy = FilenameQueryPolicy()

    for name in ["abc.mp3", "audio.mp3", "download.mp3", "track01.mp3", "test.mp3", "recording.mp3"]:
        decision = policy.resolve(title=None, artist=None, audio_path=name)
        assert decision.allow_provider_lookup is False
        assert decision.source == "filename_junk"


def test_xxxtentacion_filename_parses_artist_title() -> None:
    query = FilenameQueryParser().parse("XXXTENTACION - SAD! - (320 Kbps).mp3")

    assert query.is_meaningful is True
    assert query.artist == "XXXTENTACION"
    assert query.title == "SAD!"
    assert query.confidence == FILENAME_QUERY_CONFIDENCE


def test_hash_prefixed_filename_strips_hash_and_parses_artist_title() -> None:
    query = FilenameQueryParser().parse(
        "99196d1d35614ce495e600f6beaec046_XXXTENTACION - SAD! - (320 Kbps).mp3"
    )

    assert query.artist == "XXXTENTACION"
    assert query.title == "SAD!"
    assert query.normalized_stem == "XXXTENTACION - SAD!"


def test_taylor_swift_filename_parses_artist_title() -> None:
    query = FilenameQueryParser().parse("Taylor Swift - Cruel Summer.mp3")

    assert query.artist == "Taylor Swift"
    assert query.title == "Cruel Summer"


def test_phonecert_noisy_filename_produces_meaningful_query_without_raw_filename() -> None:
    query = FilenameQueryParser().parse(
        "[XHTDRLX3] Phonecert (폰서트) - 10CM (십센치) x Hoàng Dũng "
        "gây ấn tượng trong lần đầu kết hợp - (320 Kbps).mp3"
    )

    assert query.is_meaningful is True
    assert query.title == "Phonecert"
    assert query.artist in {"10CM", None}
    assert query.confidence < EXPLICIT_METADATA_CONFIDENCE
    assert "gây ấn tượng" not in (query.artist or "")
    assert "XHTDRLX3" not in query.normalized_stem


def test_unicode_is_preserved() -> None:
    query = FilenameQueryParser().parse("Vũ - Lạ Lùng.mp3")

    assert query.artist == "Vũ"
    assert query.title == "Lạ Lùng"
