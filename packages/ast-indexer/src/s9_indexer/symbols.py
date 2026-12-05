"""Tree-sitter based extraction of structural symbols."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import asdict, dataclass, field
from functools import cache
from pathlib import PurePath
from typing import Literal

from tree_sitter import Language, Node, Parser

LanguageName = Literal["python", "typescript", "tsx"]
SymbolKind = Literal["function", "method", "class", "interface", "type", "import"]

EXTENSIONS: dict[str, LanguageName] = {
    ".py": "python",
    ".pyi": "python",
    ".ts": "typescript",
    ".mts": "typescript",
    ".cts": "typescript",
    ".tsx": "tsx",
}


@dataclass(frozen=True)
class Symbol:
    kind: SymbolKind
    name: str
    start_line: int
    end_line: int
    signature: str
    path: str = ""
    parent: str | None = None
    names: tuple[str, ...] = field(default_factory=tuple)
    """For imports: the bound names (``import { a, b as c }`` -> ``("a", "c")``)."""

    @property
    def qualified_name(self) -> str:
        return f"{self.parent}.{self.name}" if self.parent else self.name

    def to_dict(self) -> dict:
        data = asdict(self)
        data["names"] = list(self.names)
        return data

    @classmethod
    def from_dict(cls, data: dict) -> Symbol:
        return cls(**{**data, "names": tuple(data.get("names", ()))})


def detect_language(path: str | PurePath) -> LanguageName | None:
    return EXTENSIONS.get(PurePath(path).suffix.lower())


@cache
def _parser(language: LanguageName) -> Parser:
    if language == "python":
        import tree_sitter_python as grammar

        lang = Language(grammar.language())
    elif language in ("typescript", "tsx"):
        import tree_sitter_typescript as grammar

        raw = grammar.language_tsx() if language == "tsx" else grammar.language_typescript()
        lang = Language(raw)
    else:
        raise ValueError(f"unsupported language: {language!r}")
    return Parser(lang)


def parse(source: str | bytes, language: LanguageName) -> Node:
    data = source.encode() if isinstance(source, str) else source
    return _parser(language).parse(data).root_node


def extract_symbols(
    source: str | bytes, language: LanguageName, path: str = ""
) -> list[Symbol]:
    """Return functions, classes, methods, interfaces, type aliases and imports in source order."""
    if language not in ("python", "typescript", "tsx"):
        raise ValueError(f"unsupported language: {language!r}")
    data = source.encode() if isinstance(source, str) else source
    root = parse(data, language)
    walker = _walk_python if language == "python" else _walk_typescript
    return list(walker(root, data, path, None))


def _text(node: Node | None, data: bytes) -> str:
    return data[node.start_byte : node.end_byte].decode(errors="replace") if node else ""


def _signature(node: Node, data: bytes) -> str:
    body = node.child_by_field_name("body")
    end = body.start_byte if body is not None else node.end_byte
    text = data[node.start_byte : end].decode(errors="replace")
    return " ".join(text.split()).rstrip(" {:")


def _symbol(kind, name, node, data, path, parent=None, names=(), sig_node=None) -> Symbol:
    return Symbol(
        kind=kind,
        name=name,
        start_line=node.start_point[0] + 1,
        end_line=node.end_point[0] + 1,
        signature=_signature(sig_node or node, data),
        path=path,
        parent=parent,
        names=tuple(names),
    )


# --- Python -----------------------------------------------------------------


def _walk_python(node: Node, data: bytes, path: str, cls: str | None) -> Iterator[Symbol]:
    for child in node.named_children:
        target = child
        if child.type == "decorated_definition":
            target = child.child_by_field_name("definition") or child
        if target.type == "function_definition":
            name = _text(target.child_by_field_name("name"), data)
            yield _symbol("method" if cls else "function", name, child, data, path, cls,
                          sig_node=target)
            # nested functions are implementation details; skip their bodies
        elif target.type == "class_definition":
            name = _text(target.child_by_field_name("name"), data)
            yield _symbol("class", name, child, data, path, cls, sig_node=target)
            body = target.child_by_field_name("body")
            if body is not None:
                yield from _walk_python(body, data, path, name)
        elif child.type in ("import_statement", "import_from_statement"):
            yield _python_import(child, data, path)
        elif child.type in ("if_statement", "try_statement", "block", "else_clause",
                            "except_clause", "finally_clause"):
            yield from _walk_python(child, data, path, cls)


def _python_import(node: Node, data: bytes, path: str) -> Symbol:
    names: list[str] = []
    module = ""
    if node.type == "import_from_statement":
        module = _text(node.child_by_field_name("module_name"), data)
        for item in node.children_by_field_name("name"):
            names.append(_bound_name(item, data))
        if any(c.type == "wildcard_import" for c in node.named_children):
            names.append("*")
    else:
        for item in node.children_by_field_name("name"):
            names.append(_bound_name(item, data))
        module = ", ".join(_text(i.child_by_field_name("name") or i, data)
                           for i in node.children_by_field_name("name"))
    return Symbol(
        kind="import",
        name=module,
        start_line=node.start_point[0] + 1,
        end_line=node.end_point[0] + 1,
        signature=" ".join(_text(node, data).split()),
        path=path,
        names=tuple(names),
    )


def _bound_name(item: Node, data: bytes) -> str:
    if item.type == "aliased_import":
        return _text(item.child_by_field_name("alias"), data)
    return _text(item, data).split(".")[0] if item.type == "dotted_name" else _text(item, data)


# --- TypeScript ---------------------------------------------------------------

_TS_FUNCTIONS = {"function_declaration", "generator_function_declaration",
                 "function_signature"}
_TS_CLASSES = {"class_declaration", "abstract_class_declaration", "class"}
_TS_FUNCTION_VALUES = {"arrow_function", "function_expression", "function",
                       "generator_function"}
_TS_CONTAINERS = {"export_statement", "program", "statement_block", "module",
                  "internal_module", "ambient_declaration"}


def _walk_typescript(node: Node, data: bytes, path: str, cls: str | None) -> Iterator[Symbol]:
    for child in node.named_children:
        kind = child.type
        if kind in _TS_FUNCTIONS:
            yield _symbol("function", _text(child.child_by_field_name("name"), data),
                          child, data, path)
        elif kind in _TS_CLASSES:
            name = _text(child.child_by_field_name("name"), data) or "default"
            yield _symbol("class", name, child, data, path)
            body = child.child_by_field_name("body")
            if body is not None:
                yield from _ts_class_members(body, data, path, name)
        elif kind == "interface_declaration":
            yield _symbol("interface", _text(child.child_by_field_name("name"), data),
                          child, data, path)
        elif kind == "type_alias_declaration":
            yield Symbol("type", _text(child.child_by_field_name("name"), data),
                         child.start_point[0] + 1, child.end_point[0] + 1,
                         " ".join(_text(child, data).split())[:200], path)
        elif kind in ("lexical_declaration", "variable_declaration"):
            yield from _ts_variable_functions(child, data, path)
        elif kind == "import_statement":
            yield _ts_import(child, data, path)
        elif kind in _TS_CONTAINERS:
            body = child.child_by_field_name("body")
            yield from _walk_typescript(body or child, data, path, cls)
        elif kind == "expression_statement" and child.named_children and \
                child.named_children[0].type in ("internal_module", "module"):
            yield from _walk_typescript(child, data, path, cls)


def _ts_class_members(body: Node, data: bytes, path: str, cls: str) -> Iterator[Symbol]:
    for member in body.named_children:
        if member.type in ("method_definition", "abstract_method_signature",
                           "method_signature"):
            yield _symbol("method", _text(member.child_by_field_name("name"), data),
                          member, data, path, cls)
        elif member.type in ("public_field_definition", "field_definition"):
            value = member.child_by_field_name("value")
            if value is not None and value.type in _TS_FUNCTION_VALUES:
                name = _text(member.child_by_field_name("name")
                             or member.child_by_field_name("property"), data)
                sym = _symbol("method", name, member, data, path, cls, sig_node=value)
                yield Symbol(**{**sym.__dict__, "signature": f"{name} = {sym.signature}"})


def _ts_variable_functions(node: Node, data: bytes, path: str) -> Iterator[Symbol]:
    for declarator in node.named_children:
        if declarator.type != "variable_declarator":
            continue
        value = declarator.child_by_field_name("value")
        name = _text(declarator.child_by_field_name("name"), data)
        if value is None:
            continue
        if value.type in _TS_FUNCTION_VALUES:
            sym = _symbol("function", name, node, data, path, sig_node=value)
            yield Symbol(**{**sym.__dict__, "signature": f"const {name} = {sym.signature}"})
        elif value.type == "class":
            yield _symbol("class", name, node, data, path)
            body = value.child_by_field_name("body")
            if body is not None:
                yield from _ts_class_members(body, data, path, name)


def _ts_import(node: Node, data: bytes, path: str) -> Symbol:
    source = node.child_by_field_name("source")
    module = _text(source, data).strip("'\"`")
    names: list[str] = []
    clause = next((c for c in node.named_children if c.type == "import_clause"), None)
    if clause is not None:
        for part in clause.named_children:
            if part.type == "identifier":
                names.append(_text(part, data))
            elif part.type == "namespace_import":
                ident = next((c for c in part.named_children if c.type == "identifier"), None)
                names.append(_text(ident, data))
            elif part.type == "named_imports":
                for spec in part.named_children:
                    if spec.type == "import_specifier":
                        alias = spec.child_by_field_name("alias")
                        names.append(_text(alias or spec.child_by_field_name("name"), data))
    return Symbol(
        kind="import",
        name=module,
        start_line=node.start_point[0] + 1,
        end_line=node.end_point[0] + 1,
        signature=" ".join(_text(node, data).split()),
        path=path,
        names=tuple(names),
    )
