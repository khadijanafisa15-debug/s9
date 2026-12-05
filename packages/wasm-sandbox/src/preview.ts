import { packageName } from './paths';

export const DEFAULT_PACKAGE_VERSIONS: Record<string, string> = { react: '19.2.0', 'react-dom': '19.2.0' };
export const DEFAULT_CDN = 'https://esm.sh';
export const TAILWIND_CDN = 'https://cdn.tailwindcss.com';
export const BADGE_HREF = 'https://github.com/khadijanafisa15-debug/s9';

const ALWAYS_MAPPED = ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom', 'react-dom/client'];

export function esmUrl(specifier: string, versions = DEFAULT_PACKAGE_VERSIONS, cdn = DEFAULT_CDN): string {
  const pkg = packageName(specifier);
  const version = versions[pkg];
  const url = `${cdn}/${pkg}${version ? `@${version}` : ''}${specifier.slice(pkg.length)}`;
  if (pkg === 'react') return url;
  // Keep a single React instance: every other package resolves react/react-dom through the import map.
  return `${url}?external=${pkg === 'react-dom' ? 'react' : 'react,react-dom'}`;
}

export function buildImportMap(externals: string[], versions = DEFAULT_PACKAGE_VERSIONS, cdn = DEFAULT_CDN): { imports: Record<string, string> } {
  const imports: Record<string, string> = {};
  for (const spec of [...ALWAYS_MAPPED, ...externals]) imports[spec] = esmUrl(spec, versions, cdn);
  return { imports };
}

/**
 * Injected first into every preview document: forwards uncaught errors, rejected promises,
 * console.error calls and a `ready` signal to the parent studio via postMessage.
 */
export const PREVIEW_BRIDGE_SCRIPT = `(function(){
  var post=function(type,data){try{parent.postMessage(Object.assign({source:'s9-preview',type:type},data||{}),'*')}catch(_){}};
  var str=function(a){try{return a instanceof Error?a.message:typeof a==='string'?a:JSON.stringify(a)}catch(_){return String(a)}};
  window.addEventListener('error',function(e){
    var t=e.target;
    if(t&&t!==window&&(t.src||t.href)){post('error',{message:'Failed to load resource: '+(t.src||t.href)});return;}
    post('error',{message:String(e.message||(e.error&&e.error.message)||'Unknown error'),stack:e.error&&e.error.stack?String(e.error.stack):undefined});
  },true);
  window.addEventListener('unhandledrejection',function(e){var r=e.reason;post('error',{message:'Unhandled promise rejection: '+str(r),stack:r&&r.stack?String(r.stack):undefined});});
  var ce=console.error;console.error=function(){post('console',{level:'error',message:Array.prototype.map.call(arguments,str).join(' ')});return ce.apply(console,arguments);};
  window.addEventListener('load',function(){setTimeout(function(){post('ready')},60);});
})();`;

export function badgeHtml(href = BADGE_HREF): string {
  return `<a href="${href}" target="_blank" rel="noopener" data-s9-badge style="position:fixed;right:12px;bottom:12px;z-index:2147483647;display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border-radius:999px;background:#0b0b10;color:#fff;font:600 12px/1 system-ui,sans-serif;text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.25)"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:linear-gradient(135deg,#7c3aed,#06b6d4)"></span>Built with S9</a>`;
}

export interface PreviewOptions {
  code: string;
  externals: string[];
  title?: string;
  /** Show the "Built with S9" badge (disabled by Pro white-label). */
  badge?: boolean;
  badgeHref?: string;
  /** Include the runtime error bridge (on for studio previews, off for exports). */
  bridge?: boolean;
  tailwind?: boolean;
  versions?: Record<string, string>;
  cdn?: string;
}

export function escapeInlineScript(code: string): string {
  return code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Produces a single self-contained HTML document that runs the bundled app. */
export function createPreviewHtml(options: PreviewOptions): string {
  const importMap = buildImportMap(options.externals, { ...DEFAULT_PACKAGE_VERSIONS, ...options.versions }, options.cdn);
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `<title>${escapeHtml(options.title ?? 'S9 App')}</title>`,
    options.bridge !== false ? `<script>${PREVIEW_BRIDGE_SCRIPT}</script>` : '',
    options.tailwind !== false ? `<script src="${TAILWIND_CDN}"></script>` : '',
    `<script type="importmap">${JSON.stringify(importMap)}</script>`,
    '</head>',
    '<body>',
    '<div id="root"></div>',
    `<script type="module">\n${escapeInlineScript(options.code)}\n</script>`,
    options.badge ? badgeHtml(options.badgeHref) : '',
    '</body>',
    '</html>',
  ]
    .filter(Boolean)
    .join('\n');
}
