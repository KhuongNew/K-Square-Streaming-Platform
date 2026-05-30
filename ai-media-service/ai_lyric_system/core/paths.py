from __future__ import annotations

from pathlib import Path


SERVICE_ROOT = Path(__file__).resolve().parents[2]
INPUT_DIR_NAME = "input"
OUTPUT_DIR_NAME = "outputs"
MODELS_DIR_NAME = "models"
DATABASE_FILENAME = "local_transcripts.db"


def resolve_service_path(path_value: str | Path) -> Path:
    path = Path(path_value).expanduser()
    if path.is_absolute():
        return path.resolve()
    return (SERVICE_ROOT / path).resolve()


def get_service_root() -> Path:
    return SERVICE_ROOT


def get_input_dir() -> Path:
    return resolve_service_path(INPUT_DIR_NAME)


def get_output_dir() -> Path:
    return resolve_service_path(OUTPUT_DIR_NAME)


def get_models_dir() -> Path:
    return resolve_service_path(MODELS_DIR_NAME)


def get_database_path() -> Path:
    return resolve_service_path(DATABASE_FILENAME)
