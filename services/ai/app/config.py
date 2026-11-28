"""Service settings, read from environment variables (see the repo's .env.example)."""

from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

ProviderName = Literal["fake", "gemini", "openai", "anthropic"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../../.env"), extra="ignore")

    ai_service_token: str = ""

    ai_provider: ProviderName = "fake"
    ai_judge_provider: ProviderName | Literal["none"] = "none"

    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    openai_api_key: str = ""
    openai_model: str = "gpt-4.1-mini"
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-haiku-4-5"

    grading_passes: int = 3
    # Confidence at or above this is "confident"; below it the answer needs teacher review.
    review_threshold: float = 0.75
    # Ask the second-model judge about every point (evaluation) or only low-confidence ones (normal use).
    judge_all_points: bool = False
    # Minimum fuzzy-match score (0-100) for quoted evidence to count as present in the transcript.
    evidence_match_threshold: float = 90.0


@lru_cache
def get_settings() -> Settings:
    return Settings()
