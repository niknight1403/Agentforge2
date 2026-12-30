"""Secure Python client for the Agentforge2 durable mesh runtime.

The client submits/reads mesh tasks only; it never stores provider credentials.
Execution is delegated to the Hub's shared routing policy (including OmniRoute-only mode).
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import time
import urllib.error
import urllib.request
from typing import Any, Dict, Optional
from urllib.parse import urlsplit

_SECRET_FIELD = re.compile(r"api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret|authorization|credential", re.IGNORECASE)
_IDEMPOTENCY_KEY = re.compile(r"^[a-z0-9:._/-]{1,180}$", re.IGNORECASE)
_TASK_ID = re.compile(r"^[0-9a-f-]{36}$", re.IGNORECASE)
_LOOPBACK = {"localhost", "127.0.0.1", "::1", "[::1]"}
_MAX_RESPONSE_BYTES = 1024 * 1024


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Refuse redirects so runtime bearer tokens stay on the configured origin."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class OmniMeshPythonError(RuntimeError):
    """A sanitized runtime API failure; response bodies and credentials are omitted."""

    def __init__(self, message: str, *, status: Optional[int] = None):
        super().__init__(message)
        self.status = status


class OmniMeshPython:
    """Async task client for a separately hosted Agentforge2 runtime service."""

    def __init__(
        self,
        base_url: Optional[str] = None,
        token: Optional[str] = None,
        *,
        timeout_seconds: float = 20.0,
    ) -> None:
        raw_url = str(base_url if base_url is not None else os.environ.get("AGENTFORGE_RUNTIME_URL", "")).strip()
        secret = str(token if token is not None else os.environ.get("MESH_INTERNAL_TOKEN", "")).strip()
        if not secret or len(secret) < 32:
            raise ValueError("MESH_INTERNAL_TOKEN must contain at least 32 characters.")
        try:
            parsed = urlsplit(raw_url)
            valid_host = bool(parsed.hostname)
            local_http = parsed.scheme == "http" and parsed.hostname in _LOOPBACK
            if (parsed.scheme != "https" and not local_http) or not valid_host or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ("", "/"):
                raise ValueError
        except ValueError:
            raise ValueError("AGENTFORGE_RUNTIME_URL must be a secure HTTPS origin or loopback HTTP origin.") from None
        self._root = raw_url.rstrip("/")
        self._token = secret
        self._timeout = max(1.0, min(120.0, float(timeout_seconds)))
        self._opener = urllib.request.build_opener(_NoRedirectHandler()).open

    async def submit_task(
        self,
        title: str,
        input: Dict[str, Any],
        *,
        idempotency_key: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Enqueue a runtime task. Input may contain data, never credentials."""
        if not isinstance(title, str) or not title.strip() or len(title) > 500:
            raise ValueError("title must contain 1–500 characters.")
        if not isinstance(input, dict):
            raise ValueError("input must be a JSON object.")
        _assert_no_credential_fields(input)
        headers: Dict[str, str] = {}
        if idempotency_key is not None:
            if not isinstance(idempotency_key, str) or not _IDEMPOTENCY_KEY.fullmatch(idempotency_key):
                raise ValueError("idempotency_key must contain 1–180 safe ASCII characters.")
            headers["idempotency-key"] = idempotency_key
        result = await asyncio.to_thread(
            self._request,
            "POST",
            "/tasks",
            {"title": title.strip(), "input": input},
            headers,
        )
        if not isinstance(result.get("id"), str) or result.get("status") not in {"PENDING", "RUNNING", "COMPLETED", "FAILED", "PAUSED"}:
            raise OmniMeshPythonError("Runtime returned an invalid task receipt.")
        return result

    async def get_task(self, task_id: str) -> Dict[str, Any]:
        """Read one task by its UUID; the runtime enforces the same bearer token."""
        if not isinstance(task_id, str) or not _TASK_ID.fullmatch(task_id):
            raise ValueError("task_id must be a UUID.")
        return await asyncio.to_thread(self._request, "GET", "/tasks/" + task_id, None, {})

    async def wait_task(
        self,
        task_id: str,
        *,
        timeout_seconds: float = 300.0,
        poll_interval_seconds: float = 1.0,
    ) -> Dict[str, Any]:
        """Poll until a mesh task reaches a terminal runtime state."""
        deadline = time.monotonic() + max(0.1, min(3600.0, float(timeout_seconds)))
        interval = max(0.1, min(30.0, float(poll_interval_seconds)))
        while time.monotonic() < deadline:
            task = await self.get_task(task_id)
            if task.get("status") in {"COMPLETED", "FAILED", "PAUSED"}:
                return task
            await asyncio.sleep(min(interval, max(0.0, deadline - time.monotonic())))
        raise TimeoutError("OmniMesh task did not reach a terminal state before the deadline.")

    def _request(self, method: str, path: str, payload: Optional[Dict[str, Any]], extra_headers: Dict[str, str]) -> Dict[str, Any]:
        body = None if payload is None else json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        headers = {"accept": "application/json", "authorization": "Bearer " + self._token}
        if body is not None:
            headers["content-type"] = "application/json"
        headers.update(extra_headers)
        request = urllib.request.Request(self._root + path, data=body, headers=headers, method=method)
        try:
            with self._opener(request, timeout=self._timeout) as response:
                status = int(response.getcode())
                data = response.read(_MAX_RESPONSE_BYTES + 1)
        except urllib.error.HTTPError as error:
            raise OmniMeshPythonError("Runtime request was rejected.", status=int(error.code)) from None
        except (OSError, TimeoutError) as error:
            raise OmniMeshPythonError("Runtime request failed.") from None
        if len(data) > _MAX_RESPONSE_BYTES:
            raise OmniMeshPythonError("Runtime response exceeded the size limit.", status=status)
        if status < 200 or status >= 300:
            raise OmniMeshPythonError("Runtime request was rejected.", status=status)
        try:
            decoded = json.loads(data.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise OmniMeshPythonError("Runtime returned invalid JSON.", status=status) from None
        if not isinstance(decoded, dict):
            raise OmniMeshPythonError("Runtime returned an invalid response.", status=status)
        return decoded


def _assert_no_credential_fields(value: Any, depth: int = 0) -> None:
    if depth > 16:
        raise ValueError("Task input nesting limit exceeded.")
    if isinstance(value, list):
        for item in value:
            _assert_no_credential_fields(item, depth + 1)
    elif isinstance(value, dict):
        for key, item in value.items():
            if _SECRET_FIELD.search(str(key)):
                raise ValueError("Task input must not contain credential fields.")
            _assert_no_credential_fields(item, depth + 1)
