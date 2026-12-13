import contextvars
import importlib
import json
import logging
from datetime import UTC, datetime
from typing import Any

from app.core.config import settings

request_id_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="-")


class JSONLogFormatter(logging.Formatter):
    """Structured JSON formatter with request correlation ID."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": request_id_ctx.get("-"),
        }
        if record.exc_info:
            payload["exc_info"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def configure_logging() -> None:
    """Configure structured JSON logging and optional Sentry SDK integration."""
    root_logger = logging.getLogger()
    handler = logging.StreamHandler()
    handler.setFormatter(JSONLogFormatter())

    root_logger.handlers = [handler]
    if root_logger.level == logging.NOTSET:
        root_logger.setLevel(logging.INFO)

    if settings.sentry_dsn.strip():
        try:
            sentry_sdk = importlib.import_module("sentry_sdk")
            sentry_sdk.init(
                dsn=settings.sentry_dsn.strip(),
                environment=settings.environment,
                traces_sample_rate=0.1,
            )
        except ImportError:
            logging.getLogger(__name__).info(
                "SENTRY_DSN set but sentry_sdk package is not installed; skipping Sentry init"
            )
