"""Shared-secret check for every request except /health.

The frontend calls this service only from its server (server actions and route handlers) and sends the secret in the
X-Toprot-Service-Key header. The secret is DOC_SERVICE_SECRET on both sides; it is never sent to a browser.

If DOC_SERVICE_SECRET is not set the service refuses every protected request (503), so a missing setting fails closed.
For local development only, DOC_SERVICE_ALLOW_UNAUTHENTICATED=1 turns the check off.
"""

import hmac
import os

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

HEADER = "X-Toprot-Service-Key"
OPEN_PATHS = {"/health"}


class ServiceKeyMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        # CORS preflight carries no custom headers; it is answered by the CORS middleware and grants nothing by itself.
        if request.url.path in OPEN_PATHS or request.method == "OPTIONS":
            return await call_next(request)
        if os.environ.get("DOC_SERVICE_ALLOW_UNAUTHENTICATED") == "1":
            return await call_next(request)
        secret = os.environ.get("DOC_SERVICE_SECRET", "")
        if len(secret) < 16:
            return JSONResponse({"detail": "The document service is not configured."}, status_code=503)
        given = request.headers.get(HEADER, "")
        if not hmac.compare_digest(given.encode(), secret.encode()):
            return JSONResponse({"detail": "Not authorised."}, status_code=401)
        return await call_next(request)
