"""Check that the AI model in .env works, using one or two real calls.

    cd services/ai
    uv run python -m app.devtools.check_model                 # text check (1 call)
    uv run python -m app.devtools.check_model --image page.png  # also read a page (1 more call)
    uv run python -m app.devtools.check_model --provider openrouter2

It never prints the API key.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import time
from pathlib import Path

from ..config import get_settings
from ..providers import LLMRequest, ProviderError, QuotaExceeded, build_provider, parse_json_object


async def _run(provider_name: str, image: Path | None) -> int:
    settings = get_settings()
    model = settings.model_for(provider_name)
    print(f"Provider: {provider_name}   model: {model}")
    if provider_name == "fake":
        print("AI_PROVIDER is 'fake' (the offline stand-in). Set AI_PROVIDER in .env to test a real model.")
        return 1
    try:
        provider = build_provider(provider_name, settings)
    except ProviderError as exc:
        print(f"✗ Not set up: {exc}")
        return 1

    async def ask(label: str, request: LLMRequest) -> bool:
        started = time.perf_counter()
        try:
            raw = await provider.generate_json(request)
            data = parse_json_object(raw)
        except QuotaExceeded as exc:
            kind = "daily limit" if exc.daily else "per-minute limit"
            print(f"✗ {label}: {kind} reached ({exc}). Try again in about {exc.retry_after // 60 + 1} min.")
            return False
        except (ProviderError, ValueError) as exc:
            print(f"✗ {label}: {exc}")
            return False
        print(f"✓ {label} in {time.perf_counter() - started:.1f} s: {data}")
        return True

    ok = await ask(
        "Text",
        LLMRequest(
            system="Answer with one JSON object only.",
            user='Reply with {"ok": true, "sum": <the sum of 2 and 3>}.',
            task="check",
        ),
    )
    if image is not None and ok:
        mime = "image/png" if image.suffix.lower() == ".png" else "image/jpeg"
        ok = await ask(
            "Image",
            LLMRequest(
                system="You read handwritten exam pages. Answer with one JSON object only.",
                user='Copy the first line of handwriting exactly. Reply as {"first_line": "..."}.',
                task="check",
                images=((image.read_bytes(), mime),),
            ),
        )
    print("Model works." if ok else "Model check failed.")
    return 0 if ok else 1


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--provider", default=None, help="provider name; default: AI_PROVIDER from .env")
    parser.add_argument("--image", type=Path, default=None, help="a scanned page to read")
    args = parser.parse_args()
    name = args.provider or get_settings().ai_provider
    sys.exit(asyncio.run(_run(name, args.image)))


if __name__ == "__main__":
    main()
