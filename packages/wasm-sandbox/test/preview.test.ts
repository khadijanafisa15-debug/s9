import { describe, expect, it } from 'vitest';
import { buildImportMap, createPreviewHtml, escapeInlineScript, esmUrl } from '../src/preview';

describe('preview html', () => {
  it('maps packages to esm.sh while sharing a single React', () => {
    expect(esmUrl('react')).toBe('https://esm.sh/react@19.2.0');
    expect(esmUrl('react/jsx-runtime')).toBe('https://esm.sh/react@19.2.0/jsx-runtime');
    expect(esmUrl('react-dom/client')).toBe('https://esm.sh/react-dom@19.2.0/client?external=react');
    expect(esmUrl('@tanstack/react-query')).toBe('https://esm.sh/@tanstack/react-query?external=react,react-dom');
  });

  it('always maps the React entry points', () => {
    const { imports } = buildImportMap(['lucide-react']);
    expect(Object.keys(imports)).toEqual(expect.arrayContaining(['react', 'react-dom/client', 'react/jsx-runtime', 'lucide-react']));
  });

  it('escapes closing script tags in inlined code', () => {
    expect(escapeInlineScript('a("</script>")')).toBe('a("<\\/script>")');
  });

  it('includes the error bridge and badge only when requested', () => {
    const html = createPreviewHtml({ code: 'console.log(1)', externals: [], title: 'Demo <x>', badge: true });
    expect(html).toContain('s9-preview');
    expect(html).toContain('Built with S9');
    expect(html).toContain('<title>Demo &lt;x&gt;</title>');
    expect(html).toContain('cdn.tailwindcss.com');

    const exported = createPreviewHtml({ code: '', externals: [], badge: false, bridge: false });
    expect(exported).not.toContain('Built with S9');
    expect(exported).not.toContain('s9-preview');
  });
});
