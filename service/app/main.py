import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.auth import ServiceKeyMiddleware
from app.sample_size import router as sample_size_router
from app.generate.router import router as generate_router

app = FastAPI(title="ToProt Document Service")

# Browsers never call this service: the frontend's server does, with a shared secret. CORS only limits which sites a browser would let
# read a response, so keep it to the site's own origins (https://www.toprot.org,https://toprot.org in production).
allowed_origins = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "http://localhost:3010").split(",") if o.strip()]

# Added first so it runs inside CORS: a refused request still gets proper CORS headers.
app.add_middleware(ServiceKeyMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

app.include_router(sample_size_router)
app.include_router(generate_router)


@app.get("/health")
def health():
    return {"status": "ok", "service": "toprot-document-service"}
