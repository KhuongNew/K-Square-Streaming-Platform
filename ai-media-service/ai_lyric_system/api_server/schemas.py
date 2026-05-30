from __future__ import annotations

from pydantic import BaseModel, Field


class TranscribeConfig(BaseModel):
    model: str = Field(default="medium")
    task: str = Field(default="transcribe")
    word_timestamps: bool = Field(default=False)
    vad: bool = Field(default=True)


class TaskResponse(BaseModel):
    task_id: str
    status: str
    message: str
