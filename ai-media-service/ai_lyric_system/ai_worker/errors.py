from __future__ import annotations


class AIJobError(RuntimeError):
    def __init__(self, code: str, message: str, *, transient: bool = False) -> None:
        super().__init__(message)
        self.code = code
        self.safe_message = message
        self.transient = transient


class TransientAIJobError(AIJobError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(code, message, transient=True)
