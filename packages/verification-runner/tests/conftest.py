import textwrap
from pathlib import Path

import pytest


def write(root: Path, files: dict[str, str]) -> Path:
    for rel, content in files.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(textwrap.dedent(content))
    return root


@pytest.fixture
def make_project(tmp_path):
    def factory(files: dict[str, str]) -> Path:
        return write(tmp_path / "proj", files)

    return factory
