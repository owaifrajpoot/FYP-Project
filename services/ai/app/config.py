"""Service settings, read from environment variables (see the repo's .env.example)."""

from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

ProviderName = Literal["fake", "gemini", "openai", "anthropic", "ollama", "openrouter", "openrouter2"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../../.env"), extra="ignore")

    ai_service_token: str = ""

    # Model used for rubric drafting, grading and the first handwriting read.
    ai_provider: ProviderName = "fake"
    # Second model that reviews uncertain grading verdicts (cross-check 3).
    ai_judge_provider: ProviderName | Literal["none"] = "none"
    # Second handwriting read (cross-check 1): "same" re-reads with the main model.
    ai_reader2_provider: ProviderName | Literal["none", "same"] = "same"
    # Embeddings for the meaning check and class consistency; "none" uses word similarity.
    ai_embedding_provider: Literal["none", "gemini", "openai", "ollama"] = "none"

    gemini_api_key: str = ""
    # gemini-2.5-flash was shut down on 16 Oct 2026. Flash-Lite has the most generous free tier.
    gemini_model: str = "gemini-3.1-flash-lite"
    gemini_embed_model: str = "gemini-embedding-001"
    openai_api_key: str = ""
    openai_model: str = "gpt-4.1-mini"
    openai_embed_model: str = "text-embedding-3-small"
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-haiku-4-5"
    # OpenRouter: one key, many models. "openrouter2" uses the same key with a second model, so the
    # second reader or the judge can be a different model. Never use the "openrouter/free" router:
    # it picks a random model per call, which breaks the pinned-model rule.
    openrouter_api_key: str = ""
    openrouter_model: str = "nvidia/nemotron-3.5-super-vl:free"
    openrouter_model_2: str = "google/gemma-4-31b-it:free"
    ollama_url: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5vl:7b"
    ollama_embed_model: str = "nomic-embed-text"

    # Pace real model calls (free tiers allow only a few per minute). 0 = no pacing.
    ai_requests_per_minute: int = 12

    grading_passes: int = 3
    # Confidence at or above this is "confident"; below it the answer needs teacher review.
    review_threshold: float = 0.75
    # Ask the second-model judge about every point (evaluation) or only low-confidence ones (normal use).
    judge_all_points: bool = False
    # Minimum fuzzy-match score (0-100) for quoted evidence to count as present in the transcript.
    evidence_match_threshold: float = 90.0
    # Meaning check: evidence-to-rubric-point similarity below this is flagged (embeddings only).
    meaning_min_similarity: float = 0.35

    def model_for(self, provider: str) -> str:
        """The exact model ID a provider name stands for (shown to admins and stored with results)."""
        return {
            "fake": "fake-keyword-overlap-v1",
            "gemini": self.gemini_model,
            "openai": self.openai_model,
            "anthropic": self.anthropic_model,
            "ollama": self.ollama_model,
            "openrouter": self.openrouter_model,
            "openrouter2": self.openrouter_model_2,
        }.get(provider, provider)


@lru_cache
def get_settings() -> Settings:
    return Settings()
