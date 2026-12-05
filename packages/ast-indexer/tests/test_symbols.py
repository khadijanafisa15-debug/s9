import pytest

from s9_indexer import Symbol, detect_language, extract_symbols

TS_SOURCE = """\
import React, { useState as useS, type FC } from 'react';
import * as path from "node:path";
import './side-effect.css';

export function add(a: number, b: number): number {
  return a + b;
}
export const mul = (a: number, b: number) => a * b;
function* ids() { yield 1; }

export default class Store<T> extends Base implements Repo<T> {
  private items: T[] = [];
  get(i: number): T {
    return this.items[i];
  }
  handle = async (e: Event) => {};
}

export interface Props { name: string }
export type Id = string | number;
declare module "x" { export function y(): void; }
"""

PY_SOURCE = """\
import os, json as j
from typing import Any, Optional as Opt
from . import sibling
from x import *


@dataclass
class Foo(Base):
    \"\"\"doc\"\"\"

    def bar(self, x: int) -> int:
        def inner():
            pass
        return x

    @property
    async def baz(self): ...


async def main(argv: list[str] | None = None) -> int:
    return 0


if TYPE_CHECKING:
    from y import Z
"""


def by_name(symbols: list[Symbol]) -> dict[str, Symbol]:
    return {s.qualified_name: s for s in symbols}


def test_typescript_functions_classes_and_methods():
    symbols = by_name(extract_symbols(TS_SOURCE, "typescript", path="src/store.ts"))

    assert symbols["add"].kind == "function"
    assert symbols["add"].signature == "function add(a: number, b: number): number"
    assert (symbols["add"].start_line, symbols["add"].end_line) == (5, 7)
    assert symbols["add"].path == "src/store.ts"

    assert symbols["mul"].kind == "function"
    assert symbols["mul"].signature.startswith("const mul = (a: number, b: number)")
    assert symbols["ids"].kind == "function"

    store = symbols["Store"]
    assert store.kind == "class"
    assert store.signature == "class Store<T> extends Base implements Repo<T>"
    assert symbols["Store.get"].kind == "method"
    assert symbols["Store.get"].parent == "Store"
    assert symbols["Store.handle"].signature.startswith("handle = async (e: Event)")
    assert "Store.items" not in symbols


def test_typescript_types_and_ambient_modules():
    symbols = by_name(extract_symbols(TS_SOURCE, "typescript"))
    assert symbols["Props"].kind == "interface"
    assert symbols["Id"].kind == "type"
    assert symbols["y"].kind == "function"


def test_typescript_imports():
    imports = [s for s in extract_symbols(TS_SOURCE, "typescript") if s.kind == "import"]
    assert [(i.name, i.names) for i in imports] == [
        ("react", ("React", "useS", "FC")),
        ("node:path", ("path",)),
        ("./side-effect.css", ()),
    ]


def test_tsx_components():
    source = 'export function App() { return <div className="a">hi</div>; }\n' \
             "const Badge = function () { return <b />; };\n"
    symbols = extract_symbols(source, "tsx")
    assert [(s.kind, s.name) for s in symbols] == [("function", "App"), ("function", "Badge")]


def test_python_symbols():
    symbols = by_name(extract_symbols(PY_SOURCE, "python"))

    foo = symbols["Foo"]
    assert foo.kind == "class"
    assert foo.start_line == 7  # includes the decorator
    assert foo.signature == "class Foo(Base)"

    assert symbols["Foo.bar"].kind == "method"
    assert symbols["Foo.bar"].signature == "def bar(self, x: int) -> int"
    assert symbols["Foo.baz"].signature == "async def baz(self)"
    assert "inner" not in symbols and "Foo.inner" not in symbols

    assert symbols["main"].kind == "function"
    assert symbols["main"].signature == "async def main(argv: list[str] | None = None) -> int"


def test_python_imports():
    imports = [s for s in extract_symbols(PY_SOURCE, "python") if s.kind == "import"]
    assert [(i.name, i.names) for i in imports] == [
        ("os, json", ("os", "j")),
        ("typing", ("Any", "Opt")),
        (".", ("sibling",)),
        ("x", ("*",)),
        ("y", ("Z",)),
    ]


def test_symbols_are_in_source_order():
    lines = [s.start_line for s in extract_symbols(PY_SOURCE, "python")]
    assert lines == sorted(lines)


def test_syntax_errors_still_yield_valid_symbols():
    symbols = extract_symbols("def ok():\n    pass\n\ndef broken(:\n", "python")
    assert symbols[0].name == "ok"


def test_bytes_input_and_round_trip():
    [sym] = extract_symbols(b"class A: pass", "python")
    assert Symbol.from_dict(sym.to_dict()) == sym


def test_unsupported_language():
    with pytest.raises(ValueError):
        extract_symbols("x", "ruby")  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("path", "expected"),
    [("a.py", "python"), ("a.pyi", "python"), ("b.ts", "typescript"), ("c.mts", "typescript"),
     ("d.tsx", "tsx"), ("e.js", None), ("Makefile", None)],
)
def test_detect_language(path, expected):
    assert detect_language(path) == expected
