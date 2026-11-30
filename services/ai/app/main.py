import logging
import re
import time
import uuid
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.responses import Response

from app import __version__
from app.config import get_settings
from app.logging import configure_logging

settings = get_settings()
configure_logging(settings.log_level)

logger = logging.getLogger("photobook-ai")
request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)
REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._:-]{8,128}$")
STARTED_AT = time.monotonic()

STATUS_TITLES = {
    404: "Not Found",
    405: "Method Not Allowed",
    422: "Unprocessable Content",
}


class RequestIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        candidate = request.headers.get("x-request-id")
        request_id = (
            candidate if candidate and REQUEST_ID_PATTERN.match(candidate) else str(uuid.uuid4())
        )
        token = request_id_var.set(request_id)

        try:
            response = await call_next(request)
            response.headers["x-request-id"] = request_id
            logger.debug(
                "request completed",
                extra={
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status_code": response.status_code,
                },
            )
            return response
        finally:
            request_id_var.reset(token)


app = FastAPI(
    title="PhotoBook AI",
    version=__version__,
    docs_url=None if settings.environment == "production" else "/docs",
    redoc_url=None,
)
app.add_middleware(RequestIdMiddleware)


def problem(
    request: Request,
    status: int,
    title: str,
    detail: str,
) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={
            "type": "about:blank",
            "title": title,
            "status": status,
            "detail": detail,
            "instance": request.url.path,
            "requestId": request_id_var.get(),
        },
    )


@app.get("/")
async def index() -> dict[str, str]:
    return {
        "service": "photobook-ai",
        "phase": "0",
        "docs": "/docs" if settings.environment != "production" else "disabled",
    }


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "ai",
        "version": __version__,
        "timestamp": datetime.now(UTC).isoformat(),
        "uptimeSeconds": round(time.monotonic() - STARTED_AT),
    }


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(
    request: Request,
    exc: StarletteHTTPException,
) -> JSONResponse:
    title = STATUS_TITLES.get(exc.status_code, "HTTP Error")
    return problem(request, exc.status_code, title, str(exc.detail))


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception(
        "unhandled error",
        extra={"request_id": request_id_var.get()},
    )
    return problem(
        request,
        500,
        "Internal Server Error",
        "An unexpected error occurred. The request id can be used to trace it.",
    )
