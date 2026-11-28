"""Provider registry: builds the configured AI model adapters."""

from ..config import Settings
from .base import EmbeddingProvider, LLMProvider, LLMRequest, ProviderError, parse_json_object
from .cloud import AnthropicProvider, GeminiProvider, OllamaProvider, OpenAIProvider
from .fake import FakeProvider, ScriptedProvider

__all__ = [
    "EmbeddingProvider",
    "FakeProvider",
    "LLMProvider",
    "LLMRequest",
    "ProviderError",
    "ScriptedProvider",
    "build_embedder",
    "build_provider",
    "parse_json_object",
]


def build_provider(name: str, settings: Settings) -> LLMProvider:
    if name == "fake":
        return FakeProvider()
    if name == "gemini":
        return GeminiProvider(settings.gemini_api_key, settings.gemini_model, settings.gemini_embed_model)
    if name == "openai":
        return OpenAIProvider(settings.openai_api_key, settings.openai_model, settings.openai_embed_model)
    if name == "anthropic":
        return AnthropicProvider(settings.anthropic_api_key, settings.anthropic_model)
    if name == "ollama":
        return OllamaProvider(settings.ollama_url, settings.ollama_model, settings.ollama_embed_model)
    raise ProviderError(f"Unknown AI provider '{name}'")


def build_embedder(settings: Settings) -> EmbeddingProvider | None:
    name = settings.ai_embedding_provider
    if name == "none":
        return None
    provider = build_provider(name, settings)
    if not hasattr(provider, "embed"):
        raise ProviderError(f"Provider '{name}' does not support embeddings")
    return provider  # type: ignore[return-value]
