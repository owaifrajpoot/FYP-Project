"""Adapters for cloud AI providers.

Each SDK is imported lazily, so the service runs (with the fake provider) even when the provider
packages are not installed. Install them with `uv sync --extra providers`.
"""

from __future__ import annotations

from .base import LLMRequest, ProviderError


class GeminiProvider:
    name = "gemini"

    def __init__(self, api_key: str, model: str) -> None:
        if not api_key:
            raise ProviderError("GEMINI_API_KEY is not set")
        try:
            from google import genai
        except ImportError as exc:  # pragma: no cover - depends on optional package
            raise ProviderError("google-genai is not installed (uv sync --extra providers)") from exc
        self._genai = genai
        self._client = genai.Client(api_key=api_key)
        self.model = model

    async def generate_json(self, request: LLMRequest) -> str:  # pragma: no cover - network
        from google.genai import types

        try:
            response = await self._client.aio.models.generate_content(
                model=self.model,
                contents=request.user,
                config=types.GenerateContentConfig(
                    system_instruction=request.system,
                    temperature=request.temperature,
                    response_mime_type="application/json",
                ),
            )
        except Exception as exc:
            raise ProviderError(f"Gemini call failed: {exc}") from exc
        if not response.text:
            raise ProviderError("Gemini returned an empty response")
        return response.text


class OpenAIProvider:
    name = "openai"

    def __init__(self, api_key: str, model: str) -> None:
        if not api_key:
            raise ProviderError("OPENAI_API_KEY is not set")
        try:
            from openai import AsyncOpenAI
        except ImportError as exc:  # pragma: no cover
            raise ProviderError("openai is not installed (uv sync --extra providers)") from exc
        self._client = AsyncOpenAI(api_key=api_key)
        self.model = model

    async def generate_json(self, request: LLMRequest) -> str:  # pragma: no cover - network
        try:
            response = await self._client.chat.completions.create(
                model=self.model,
                temperature=request.temperature,
                response_format={"type": "json_object"},
                messages=[
                    {"role": "system", "content": request.system},
                    {"role": "user", "content": request.user},
                ],
            )
        except Exception as exc:
            raise ProviderError(f"OpenAI call failed: {exc}") from exc
        content = response.choices[0].message.content
        if not content:
            raise ProviderError("OpenAI returned an empty response")
        return content


class AnthropicProvider:
    name = "anthropic"

    def __init__(self, api_key: str, model: str) -> None:
        if not api_key:
            raise ProviderError("ANTHROPIC_API_KEY is not set")
        try:
            from anthropic import AsyncAnthropic
        except ImportError as exc:  # pragma: no cover
            raise ProviderError("anthropic is not installed (uv sync --extra providers)") from exc
        self._client = AsyncAnthropic(api_key=api_key)
        self.model = model

    async def generate_json(self, request: LLMRequest) -> str:  # pragma: no cover - network
        try:
            response = await self._client.messages.create(
                model=self.model,
                max_tokens=4096,
                temperature=request.temperature,
                system=request.system + "\n\nRespond with a single JSON object and nothing else.",
                messages=[{"role": "user", "content": request.user}],
            )
        except Exception as exc:
            raise ProviderError(f"Anthropic call failed: {exc}") from exc
        text = "".join(block.text for block in response.content if block.type == "text")
        if not text:
            raise ProviderError("Anthropic returned an empty response")
        return text
