"""Adapters for cloud AI providers and for local models served by Ollama.

Each SDK is imported lazily, so the service runs (with the fake provider) even when the provider
packages are not installed. Install them with `uv sync --extra providers`.
"""

from __future__ import annotations

import base64

import httpx

from .base import LLMRequest, ProviderError


class GeminiProvider:
    name = "gemini"

    def __init__(self, api_key: str, model: str, embed_model: str = "gemini-embedding-001") -> None:
        if not api_key:
            raise ProviderError("GEMINI_API_KEY is not set")
        try:
            from google import genai
        except ImportError as exc:  # pragma: no cover - depends on optional package
            raise ProviderError("google-genai is not installed (uv sync --extra providers)") from exc
        self._client = genai.Client(api_key=api_key)
        self.model = model
        self.embed_model = embed_model

    async def generate_json(self, request: LLMRequest) -> str:  # pragma: no cover - network
        from google.genai import types

        parts: list = [types.Part.from_bytes(data=data, mime_type=mime) for data, mime in request.images]
        parts.append(request.user)
        try:
            response = await self._client.aio.models.generate_content(
                model=self.model,
                contents=parts,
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

    async def embed(self, texts: list[str]) -> list[list[float]]:  # pragma: no cover - network
        try:
            result = await self._client.aio.models.embed_content(model=self.embed_model, contents=texts)
        except Exception as exc:
            raise ProviderError(f"Gemini embedding failed: {exc}") from exc
        return [list(e.values) for e in result.embeddings]


class OpenAIProvider:
    """OpenAI, or any service with the same API (OpenRouter) when `base_url` is given."""

    name = "openai"

    def __init__(
        self,
        api_key: str,
        model: str,
        embed_model: str = "text-embedding-3-small",
        *,
        base_url: str | None = None,
        name: str = "openai",
        key_name: str = "OPENAI_API_KEY",
        headers: dict[str, str] | None = None,
    ) -> None:
        if not api_key:
            raise ProviderError(f"{key_name} is not set")
        try:
            from openai import AsyncOpenAI
        except ImportError as exc:  # pragma: no cover
            raise ProviderError("openai is not installed (uv sync --extra providers)") from exc
        # Retries are handled by MeteredProvider so every attempt is paced and counted.
        self._client = AsyncOpenAI(api_key=api_key, base_url=base_url, max_retries=0, default_headers=headers)
        self.name = name
        self.model = model
        self.embed_model = embed_model
        self._json_mode = True

    async def generate_json(self, request: LLMRequest) -> str:  # pragma: no cover - network
        content: list[dict] = [{"type": "text", "text": request.user}]
        for data, mime in request.images:
            url = f"data:{mime};base64,{base64.b64encode(data).decode()}"
            content.append({"type": "image_url", "image_url": {"url": url}})
        messages = [{"role": "system", "content": request.system}, {"role": "user", "content": content}]
        try:
            kwargs: dict = {"model": self.model, "temperature": request.temperature, "messages": messages}
            if self._json_mode:
                kwargs["response_format"] = {"type": "json_object"}
            try:
                response = await self._client.chat.completions.create(**kwargs)
            except Exception as exc:
                # Some models behind OpenRouter do not support JSON mode; the prompts ask for JSON anyway.
                if not self._json_mode or "response_format" not in str(exc):
                    raise
                self._json_mode = False
                kwargs.pop("response_format")
                response = await self._client.chat.completions.create(**kwargs)
        except Exception as exc:
            raise ProviderError(f"{self.name} call failed: {exc}") from exc
        if not response.choices:
            raise ProviderError(f"{self.name} returned no answer")
        text = response.choices[0].message.content
        if not text:
            raise ProviderError(f"{self.name} returned an empty response")
        return text

    async def embed(self, texts: list[str]) -> list[list[float]]:  # pragma: no cover - network
        try:
            result = await self._client.embeddings.create(model=self.embed_model, input=texts)
        except Exception as exc:
            raise ProviderError(f"OpenAI embedding failed: {exc}") from exc
        return [d.embedding for d in result.data]


class OpenRouterProvider(OpenAIProvider):
    """OpenRouter: one key for many models (including free ones), OpenAI-compatible API."""

    def __init__(self, api_key: str, model: str, name: str = "openrouter") -> None:
        super().__init__(
            api_key,
            model,
            base_url="https://openrouter.ai/api/v1",
            name=name,
            key_name="OPENROUTER_API_KEY",
            headers={"X-Title": "Fairmark exam checking (FYP)"},
        )

    async def embed(self, texts: list[str]) -> list[list[float]]:  # pragma: no cover
        raise ProviderError("OpenRouter is not used for embeddings; set AI_EMBEDDING_PROVIDER to none")


class AnthropicProvider:
    name = "anthropic"

    def __init__(self, api_key: str, model: str) -> None:
        if not api_key:
            raise ProviderError("ANTHROPIC_API_KEY is not set")
        try:
            from anthropic import AsyncAnthropic
        except ImportError as exc:  # pragma: no cover
            raise ProviderError("anthropic is not installed (uv sync --extra providers)") from exc
        self._client = AsyncAnthropic(api_key=api_key, max_retries=0)
        self.model = model

    async def generate_json(self, request: LLMRequest) -> str:  # pragma: no cover - network
        content: list[dict] = [
            {
                "type": "image",
                "source": {"type": "base64", "media_type": mime, "data": base64.b64encode(data).decode()},
            }
            for data, mime in request.images
        ]
        content.append({"type": "text", "text": request.user})
        try:
            response = await self._client.messages.create(
                model=self.model,
                max_tokens=4096,
                temperature=request.temperature,
                system=request.system + "\n\nRespond with a single JSON object and nothing else.",
                messages=[{"role": "user", "content": content}],
            )
        except Exception as exc:
            raise ProviderError(f"Anthropic call failed: {exc}") from exc
        text = "".join(block.text for block in response.content if block.type == "text")
        if not text:
            raise ProviderError("Anthropic returned an empty response")
        return text


class OllamaProvider:
    """Free local models served by Ollama (https://ollama.com), e.g. qwen2.5vl for reading."""

    name = "ollama"

    def __init__(
        self, base_url: str, model: str, embed_model: str = "nomic-embed-text", timeout: float = 300.0
    ) -> None:
        self._url = base_url.rstrip("/")
        self.model = model
        self.embed_model = embed_model
        self._timeout = timeout

    async def generate_json(self, request: LLMRequest) -> str:  # pragma: no cover - network
        user: dict = {"role": "user", "content": request.user}
        if request.images:
            user["images"] = [base64.b64encode(data).decode() for data, _ in request.images]
        body = {
            "model": self.model,
            "messages": [{"role": "system", "content": request.system}, user],
            "format": "json",
            "stream": False,
            "options": {"temperature": request.temperature},
        }
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                response = await client.post(f"{self._url}/api/chat", json=body)
                response.raise_for_status()
        except httpx.HTTPError as exc:
            raise ProviderError(f"Ollama call failed ({self._url}): {exc}") from exc
        text = response.json().get("message", {}).get("content", "")
        if not text:
            raise ProviderError("Ollama returned an empty response")
        return text

    async def embed(self, texts: list[str]) -> list[list[float]]:  # pragma: no cover - network
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                response = await client.post(
                    f"{self._url}/api/embed", json={"model": self.embed_model, "input": texts}
                )
                response.raise_for_status()
        except httpx.HTTPError as exc:
            raise ProviderError(f"Ollama embedding failed: {exc}") from exc
        return response.json()["embeddings"]
