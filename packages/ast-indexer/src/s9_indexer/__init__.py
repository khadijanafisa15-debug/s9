def extract_symbols(source,language):
    from tree_sitter import Language,Parser
    import tree_sitter_python as py, tree_sitter_typescript as ts
    if language not in ('python','typescript'): raise ValueError('unsupported language')
    lang=Language(py.language()) if language=='python' else Language(ts.language_typescript()); tree=Parser(lang).parse(source.encode()); kinds={'function_definition','class_definition','import_statement','import_from_statement'} if language=='python' else {'function_declaration','class_declaration','import_statement'}; out=[]
    def walk(n):
        if n.type in kinds:
            ident=next((c for c in n.children if c.type in ('identifier','type_identifier')),None);out.append({'kind':n.type,'name':ident.text.decode() if ident else n.type,'start_line':n.start_point.row+1,'end_line':n.end_point.row+1,'text':source[n.start_byte:n.end_byte]})
        for c in n.children:walk(c)
    walk(tree.root_node);return out
class SymbolIndex:
    def __init__(self,path='.s9-index'):
        import lancedb
        self.db=lancedb.connect(path);self.table=None
    def add(self,rows):
        if rows:self.table=self.db.create_table('symbols',data=rows,mode='overwrite') if self.table is None else self.table.add(rows)
    def search(self,query,limit=10):
        if self.table is None:
            try:self.table=self.db.open_table('symbols')
            except Exception:return []
        return self.table.search(query,query_type='fts').limit(limit).to_list()
