"""Versioned prompt templates.

Every prompt lives in a file named `<name>.v<version>.md` with a `---system---` part and a
`---user---` part. Placeholders use `$name` (string.Template), so JSON braces need no escaping.
The version used is stored with every AI result, so results stay reproducible and comparable.
To change a prompt, add a new version file and bump ACTIVE_VERSIONS; never edit an old one.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from string import Template

PROMPT_DIR = Path(__file__).parent

ACTIVE_VERSIONS: dict[str, int] = {
    "rubric_draft": 1,
    "grade_points": 1,
    "judge_point": 1,
    "read_page": 1,
}


@dataclass(frozen=True)
class Prompt:
    name: str
    version: int
    system: Template
    user: Template

    @property
    def id(self) -> str:
        return f"{self.name}.v{self.version}"

    def render(self, **values: object) -> tuple[str, str]:
        text = {k: str(v) for k, v in values.items()}
        return self.system.substitute(text), self.user.substitute(text)


@lru_cache
def load_prompt(name: str, version: int | None = None) -> Prompt:
    version = version or ACTIVE_VERSIONS[name]
    raw = (PROMPT_DIR / f"{name}.v{version}.md").read_text(encoding="utf-8")
    try:
        _, rest = raw.split("---system---", 1)
        system, user = rest.split("---user---", 1)
    except ValueError as exc:
        raise ValueError(f"Prompt {name}.v{version} must contain ---system--- and ---user---") from exc
    return Prompt(name, version, Template(system.strip()), Template(user.strip()))


def active_prompt_ids() -> dict[str, str]:
    return {name: load_prompt(name).id for name in ACTIVE_VERSIONS}
