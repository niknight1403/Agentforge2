"""Resilience-Paket: fail-closed Python-Routing für OmniRoute/OmniMesh."""
from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlsplit

from .router import (
    AllProvidersFailed,
    CooldownPolicy,
    LatenzStat,
    ProviderConfig,
    ResilienceRouter,
    classify_status,
)

__all__ = [
    "AllProvidersFailed",
    "CooldownPolicy",
    "LatenzStat",
    "ProviderConfig",
    "ResilienceRouter",
    "classify_status",
    "load_env_file",
    "load_config",
    "build_router",
    "DEFAULT_CONFIG_PATH",
]
__version__ = "1.1.0"

DEFAULT_CONFIG_PATH = Path(__file__).resolve().parents[2] / "config" / "resilience_config.yaml"

_FREE_GROQ_MODELS = {
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
}
_MODEL_ID = re.compile(r"^[a-z0-9][a-z0-9._:/-]{1,199}$", re.IGNORECASE)


def load_env_file(path: str | Path = ".env", *, override: bool = False) -> Dict[str, str]:
    """Liest KEY=VALUE aus .env, ohne zu blockieren wenn die Datei fehlt."""
    loaded: Dict[str, str] = {}
    p = Path(path)
    if not p.is_file():
        return loaded
    try:
        for raw in p.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if not key or (key in os.environ and not override):
                continue
            os.environ[key] = value
            loaded[key] = value
    except OSError:
        return loaded
    return loaded


def load_config(path: Optional[str | Path] = None) -> Dict[str, Any]:
    """Lädt optionale Cooldowns; ohne gültige Provider-Konfiguration keine Route."""
    cfg_path = Path(path) if path else DEFAULT_CONFIG_PATH
    data: Dict[str, Any] = {}
    if cfg_path.is_file():
        try:
            import yaml  # type: ignore

            loaded = yaml.safe_load(cfg_path.read_text(encoding="utf-8")) or {}
            if isinstance(loaded, dict):
                data = loaded
        except Exception:  # YAML defekt oder PyYAML fehlt: sicher ohne Provider starten.
            data = {}
    data.setdefault("providers", [])
    data.setdefault("defaults", {"timeout_seconds": 45.0})
    data.setdefault("cooldowns", {"rate_limit": 120, "server_error": 60, "quota": 3600, "network": 30})
    return data


def _enabled(value: object) -> bool:
    return str(value or "").strip().lower() in {"1", "true", "yes", "on"}


def _omniroute_base_url(env: Dict[str, str]) -> str:
    raw = str(env.get("VF_OMNIROUTE_BASE_URL", "")).strip()
    if not raw:
        return ""
    try:
        url = urlsplit(raw)
        if (url.scheme != "https" or not url.hostname or url.username or url.password or url.port or
                url.query or url.fragment or url.path.rstrip("/") != "/v1"):
            return ""
        return f"https://{url.netloc}/v1"
    except ValueError:
        return ""


def _allowed_omniroute_model(value: str) -> bool:
    model = value.strip().lower()
    if not _MODEL_ID.fullmatch(model) or "/" not in model:
        return False
    provider, model_id = model.split("/", 1)
    if provider == "openrouter":
        return model_id.endswith(":free") and len(model_id) > 5
    if provider == "groq":
        return model_id in _FREE_GROQ_MODELS
    if provider == "gemini":
        return model_id == "gemini-3.1-flash-lite"
    return False


def _omniroute_providers(env: Dict[str, str]) -> List[Dict[str, Any]]:
    base_url = _omniroute_base_url(env)
    if not base_url:
        return []
    models = list(dict.fromkeys(
        item.strip().lower()
        for item in str(env.get("VF_OMNIROUTE_FREE_MODELS", "")).split(",")
        if _allowed_omniroute_model(item)
    ))[:10]
    return [
        {
            "name": f"omniroute-free-{index + 1}",
            "kind": "omniroute",
            "priority": index + 1,
            "base_url": base_url,
            "model": model,
            "api_key_env": "OMNIROUTE_API_KEY",
        }
        for index, model in enumerate(models)
    ]


def build_router(
    config: Optional[Dict[str, Any]] = None,
    *,
    env: Optional[Dict[str, str]] = None,
    transport=None,
) -> ResilienceRouter:
    """Erzeugt den Router mit Fail-closed OmniRoute-Policy.

    `transport` ist ein vertrauenswürdiger In-Process-Test-/Offline-Adapter. Er
    erhält Provider-Schlüssel und umgeht die Redirect-Sperren der eingebauten
    HTTP-Transporte; Produktionsaufrufe dürfen ihn nicht setzen.
    """
    source_env = env if env is not None else os.environ
    cfg = dict(config) if config is not None else load_config()
    if _enabled(source_env.get("VF_OMNIROUTE_ONLY")):
        cfg["providers"] = _omniroute_providers(source_env)
    cds = cfg.get("cooldowns") or {}
    policy = CooldownPolicy(
        rate_limit=int(cds.get("rate_limit", 120)),
        server_error=int(cds.get("server_error", 60)),
        quota=int(cds.get("quota", 3600)),
        network=int(cds.get("network", 30)),
    )
    providers: List[ProviderConfig] = []
    for item in cfg.get("providers", []):
        own = item.get("cooldowns") or {}
        c = CooldownPolicy(
            rate_limit=int(own.get("rate_limit", policy.rate_limit)),
            server_error=int(own.get("server_error", policy.server_error)),
            quota=int(own.get("quota", policy.quota)),
            network=int(own.get("network", policy.network)),
        )
        providers.append(
            ProviderConfig(
                name=str(item["name"]),
                kind=str(item.get("kind", "openai-compatible")),
                base_url=str(item["base_url"]),
                model=str(item.get("model", "")),
                priority=int(item.get("priority", 100)),
                api_key_env=str(item.get("api_key_env", "")),
                is_local=bool(item.get("is_local", False)),
                cooldown=c,
            )
        )
    defaults = cfg.get("defaults") or {}
    return ResilienceRouter(
        providers,
        env=source_env,
        timeout_seconds=float(defaults.get("timeout_seconds", 45.0)),
        transport=transport,
    )
