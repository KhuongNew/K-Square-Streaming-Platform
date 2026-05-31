from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path


EXPLICIT_METADATA_CONFIDENCE = 1.0
FILENAME_QUERY_CONFIDENCE = 0.72
FILENAME_TITLE_ONLY_CONFIDENCE = 0.62

JUNK_NAMES = {
    "abc",
    "audio",
    "download",
    "recording",
    "song",
    "test",
    "untitled",
    "unknown",
}
NOISE_PHRASES = (
    "lyrics",
    "lyric video",
    "official audio",
    "official music video",
    "official video",
    "music video",
    "mv",
)
DESCRIPTIVE_PHRASES = (
    "gây ấn tượng",
    "gay an tuong",
    "lần đầu kết hợp",
    "lan dau ket hop",
    "official",
)


@dataclass(frozen=True)
class FilenameQuery:
    title: str | None
    artist: str | None
    confidence: float
    source: str = "filename"
    is_meaningful: bool = False
    normalized_stem: str = ""
    warnings: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class QueryPolicyDecision:
    title: str | None
    artist: str | None
    allow_provider_lookup: bool
    source: str
    confidence: float
    filename_query: FilenameQuery | None = None


class FilenameQueryParser:
    def parse(self, path_or_name: str | Path) -> FilenameQuery:
        original_stem = Path(path_or_name).stem
        cleaned = self._clean_stem(original_stem)
        warnings: list[str] = []

        if self._is_junk(cleaned):
            return FilenameQuery(
                title=None,
                artist=None,
                confidence=0.0,
                is_meaningful=False,
                normalized_stem=cleaned,
                warnings=["filename is not meaningful enough for provider lookup"],
            )

        parts = [part.strip() for part in cleaned.split(" - ") if part.strip()]
        title: str | None = None
        artist: str | None = None
        confidence = FILENAME_QUERY_CONFIDENCE

        if len(parts) >= 2:
            if self._looks_like_title_first(parts):
                title = self._clean_title(parts[0])
                artist = self._clean_artist(parts[1])
                confidence = FILENAME_TITLE_ONLY_CONFIDENCE
            elif self._looks_like_artist(parts[0]):
                artist = self._clean_artist(parts[0])
                title = self._clean_title(parts[1])
            else:
                title = self._clean_title(parts[0])
                artist = self._clean_artist(parts[1])
                confidence = FILENAME_TITLE_ONLY_CONFIDENCE
        else:
            title = self._clean_title(cleaned)
            confidence = FILENAME_TITLE_ONLY_CONFIDENCE

        if artist and self._contains_descriptive_phrase(artist):
            warnings.append("artist candidate contained descriptive noise and was dropped")
            artist = None
            confidence = min(confidence, FILENAME_TITLE_ONLY_CONFIDENCE)

        if title and self._contains_descriptive_phrase(title):
            title = self._trim_descriptive_tail(title)

        if not title or self._is_junk(title):
            return FilenameQuery(
                title=None,
                artist=None,
                confidence=0.0,
                is_meaningful=False,
                normalized_stem=cleaned,
                warnings=["filename title candidate is not meaningful"],
            )

        return FilenameQuery(
            title=title,
            artist=artist,
            confidence=confidence,
            is_meaningful=True,
            normalized_stem=cleaned,
            warnings=warnings,
        )

    def _clean_stem(self, stem: str) -> str:
        value = stem.strip()
        value = re.sub(r"^\[[A-Za-z0-9_-]{4,16}\]\s*", "", value)
        while True:
            stripped = re.sub(r"^[a-fA-F0-9]{16,}[_\-\s]+", "", value)
            if stripped == value:
                break
            value = stripped
        value = re.sub(r"\(\s*\d{2,4}\s*kbps\s*\)", "", value, flags=re.IGNORECASE)
        value = re.sub(r"\[\s*\d{2,4}\s*kbps\s*\]", "", value, flags=re.IGNORECASE)
        for phrase in NOISE_PHRASES:
            value = re.sub(
                rf"[\(\[]\s*{re.escape(phrase)}\s*[\)\]]",
                "",
                value,
                flags=re.IGNORECASE,
            )
        value = value.replace("–", "-").replace("|", "-").replace("_", " - ")
        value = re.sub(r"\s*-\s*", " - ", value)
        value = re.sub(r"\s+", " ", value)
        return value.strip(" -")

    def _clean_title(self, value: str) -> str:
        value = re.sub(r"\([^)]*\)", "", value)
        value = re.sub(r"\[[^]]*\]", "", value)
        value = re.sub(r"\s+", " ", value)
        return value.strip(" -")

    def _clean_artist(self, value: str) -> str | None:
        value = re.sub(r"\([^)]*\)", "", value)
        value = re.sub(r"\[[^]]*\]", "", value)
        value = value.split(" x ")[0].strip() if " x " in value else value.strip()
        value = re.sub(r"\s+", " ", value)
        return value.strip(" -") or None

    def _looks_like_artist(self, value: str) -> bool:
        key = value.casefold()
        if self._contains_descriptive_phrase(value):
            return False
        return not any(phrase in key for phrase in ("official", "lyrics", "lyric"))

    def _looks_like_title_first(self, parts: list[str]) -> bool:
        if len(parts) > 2:
            return True
        second = parts[1]
        return " x " in second or self._contains_descriptive_phrase(second)

    def _is_junk(self, value: str) -> bool:
        key = re.sub(r"[^a-zA-Z0-9]+", "", value).casefold()
        if not key:
            return True
        if key in JUNK_NAMES:
            return True
        if re.fullmatch(r"track\d{1,3}", key):
            return True
        has_signal = any(char in value for char in ("!", "?", "'", "&")) or any(
            char.isupper() for char in value
        )
        if len(key) <= 3 and not any(char.isspace() for char in value) and not has_signal:
            return True
        return False

    def _contains_descriptive_phrase(self, value: str) -> bool:
        key = value.casefold()
        return any(phrase in key for phrase in DESCRIPTIVE_PHRASES)

    def _trim_descriptive_tail(self, value: str) -> str:
        for phrase in DESCRIPTIVE_PHRASES:
            index = value.casefold().find(phrase)
            if index > 0:
                return value[:index].strip(" -")
        return value


class FilenameQueryPolicy:
    def __init__(self, parser: FilenameQueryParser | None = None) -> None:
        self.parser = parser or FilenameQueryParser()

    def resolve(
        self,
        *,
        title: str | None,
        artist: str | None,
        audio_path: str | Path,
    ) -> QueryPolicyDecision:
        normalized_title = title.strip() if title and title.strip() else None
        normalized_artist = artist.strip() if artist and artist.strip() else None

        if normalized_title or normalized_artist:
            return QueryPolicyDecision(
                title=normalized_title,
                artist=normalized_artist,
                allow_provider_lookup=True,
                source="explicit",
                confidence=EXPLICIT_METADATA_CONFIDENCE,
                filename_query=None,
            )

        filename_query = self.parser.parse(audio_path)
        if filename_query.is_meaningful:
            return QueryPolicyDecision(
                title=filename_query.title,
                artist=filename_query.artist,
                allow_provider_lookup=True,
                source="filename",
                confidence=filename_query.confidence,
                filename_query=filename_query,
            )

        return QueryPolicyDecision(
            title=None,
            artist=None,
            allow_provider_lookup=False,
            source="filename_junk",
            confidence=0.0,
            filename_query=filename_query,
        )
