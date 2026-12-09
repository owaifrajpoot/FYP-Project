"""Provider registry: builds the configured AI model adapters."""

from ..config import Settings
from .base import EmbeddingProvider, LLMProvider, LLMRequest, ProviderError, QuotaExceeded, parse_json_object
from .cloud import AnthropicProvider, GeminiProvider, OllamaProvider, OpenAIProvider, OpenRouterProvider
from .fake import FakeProvider, ScriptedProvider
from .metered import MeteredProvider, classify_quota

__all__ = [
    "EmbeddingProvider",
    "FakeProvider",
    "LLMProvider",
    "LLMRequest",
    "ProviderError",
    "QuotaExceeded",
    "MeteredProvider",
    "classify_quota",
    "ScriptedProvider",
    "build_embedder",
    "build_provider",
    "parse_json_object",
]


def _raw_provider(name: str, settings: Settings) -> LLMProvider:
    if name == "gemini":
        return GeminiProvider(settings.gemini_api_key, settings.gemini_model, settings.gemini_embed_model)
    if name == "openai":
        return OpenAIProvider(settings.openai_api_key, settings.openai_model, settings.openai_embed_model)
    if name == "anthropic":
        return AnthropicProvider(settings.anthropic_api_key, settings.anthropic_model)
    if name == "ollama":
        return OllamaProvider(settings.ollama_url, settings.ollama_model, settings.ollama_embed_model)
    if name == "openrouter":
        return OpenRouterProvider(settings.openrouter_api_key, settings.openrouter_model)
    if name == "openrouter2":
        return OpenRouterProvider(
            settings.openrouter_api_key, settings.openrouter_model_2, name="openrouter2"
        )
    raise ProviderError(f"Unknown AI provider '{name}'")


def build_provider(name: str, settings: Settings) -> LLMProvider:
    if name == "fake":
        return FakeProvider()
    # Local models have no quota, so they are not paced.
    rpm = 0 if name == "ollama" else settings.ai_requests_per_minute
    return MeteredProvider(_raw_provider(name, settings), requests_per_minute=rpm)


def build_embedder(settings: Settings) -> EmbeddingProvider | None:
    name = settings.ai_embedding_provider
    if name == "none":
        return None
    provider = build_provider(name, settings)
    if not hasattr(provider, "embed"):
        raise ProviderError(f"Provider '{name}' does not support embeddings")
    return provider  # type: ignore[return-value]
