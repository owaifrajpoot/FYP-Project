"""Provider registry: builds the configured AI model adapter."""

from ..config import Settings
from .base import LLMProvider, LLMRequest, ProviderError, parse_json_object
from .cloud import AnthropicProvider, GeminiProvider, OpenAIProvider
from .fake import FakeProvider, ScriptedProvider

__all__ = [
    "LLMProvider",
    "LLMRequest",
    "ProviderError",
    "FakeProvider",
    "ScriptedProvider",
    "build_provider",
    "parse_json_object",
]


def build_provider(name: str, settings: Settings) -> LLMProvider:
    if name == "fake":
        return FakeProvider()
    if name == "gemini":
        return GeminiProvider(settings.gemini_api_key, settings.gemini_model)
    if name == "openai":
        return OpenAIProvider(settings.openai_api_key, settings.openai_model)
    if name == "anthropic":
        return AnthropicProvider(settings.anthropic_api_key, settings.anthropic_model)
    raise ProviderError(f"Unknown AI provider '{name}'")
