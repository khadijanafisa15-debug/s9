from s9_indexer import extract_symbols
def test_python_function(): assert any(x['kind']=='function_definition' for x in extract_symbols('def f(): pass','python'))
def test_typescript_function(): assert any(x['kind']=='function_declaration' for x in extract_symbols('function f() {}','typescript'))