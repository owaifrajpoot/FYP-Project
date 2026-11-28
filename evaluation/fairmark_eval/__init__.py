"""Evaluation toolkit for Fairmark (Module 7). Runs the AI service's own code in-process."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
AI_SERVICE = ROOT / "services" / "ai"
if str(AI_SERVICE) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE))
