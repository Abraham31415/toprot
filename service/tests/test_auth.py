import importlib

import pytest
from fastapi.testclient import TestClient

SECRET = "s" * 32
BODY = {"study_title": "T", "version_number": 1, "variables": []}


def client(monkeypatch, secret=SECRET, allow=None):
    if secret is None:
        monkeypatch.delenv("DOC_SERVICE_SECRET", raising=False)
    else:
        monkeypatch.setenv("DOC_SERVICE_SECRET", secret)
    if allow is None:
        monkeypatch.delenv("DOC_SERVICE_ALLOW_UNAUTHENTICATED", raising=False)
    else:
        monkeypatch.setenv("DOC_SERVICE_ALLOW_UNAUTHENTICATED", allow)
    import app.main

    importlib.reload(app.main)
    return TestClient(app.main.app)


def first_post_path(c):
    return next(r.path for r in c.app.routes if "POST" in getattr(r, "methods", set()))


def test_health_needs_no_key(monkeypatch):
    c = client(monkeypatch)
    assert c.get("/health").status_code == 200


def test_missing_or_wrong_key_is_refused(monkeypatch):
    c = client(monkeypatch)
    path = first_post_path(c)
    assert c.post(path, json=BODY).status_code == 401
    assert c.post(path, json=BODY, headers={"X-Toprot-Service-Key": "wrong"}).status_code == 401


def test_right_key_reaches_the_route(monkeypatch):
    c = client(monkeypatch)
    r = c.post(first_post_path(c), json=BODY, headers={"X-Toprot-Service-Key": SECRET})
    assert r.status_code not in (401, 503)


def test_unconfigured_secret_fails_closed(monkeypatch):
    c = client(monkeypatch, secret=None)
    assert c.post(first_post_path(c), json=BODY, headers={"X-Toprot-Service-Key": ""}).status_code == 503
    c = client(monkeypatch, secret="short")
    assert c.post(first_post_path(c), json=BODY, headers={"X-Toprot-Service-Key": "short"}).status_code == 503


def test_local_development_switch(monkeypatch):
    c = client(monkeypatch, secret=None, allow="1")
    assert c.post(first_post_path(c), json=BODY).status_code not in (401, 503)
