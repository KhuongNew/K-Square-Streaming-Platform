from __future__ import annotations

import sys
from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from ai_lyric_system.core.paths import (  # noqa: E402
    get_database_path,
    get_input_dir,
    get_models_dir,
    get_output_dir,
    get_service_root,
    resolve_service_path,
)


def test_relative_paths_resolve_under_service_root() -> None:
    service_root = get_service_root()

    assert resolve_service_path("input") == service_root / "input"
    assert get_input_dir() == service_root / "input"
    assert get_output_dir() == service_root / "outputs"
    assert get_models_dir() == service_root / "models"


def test_absolute_path_stays_absolute(tmp_path: Path) -> None:
    resolved = resolve_service_path(tmp_path)

    assert resolved == tmp_path.resolve()


def test_database_path_resolves_to_service_sqlite() -> None:
    assert get_database_path() == get_service_root() / "local_transcripts.db"
