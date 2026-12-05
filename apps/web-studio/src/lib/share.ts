import { strFromU8, strToU8, unzlibSync, zlibSync } from 'fflate';
import type { ProjectFiles } from '@s9/wasm-sandbox/browser';

const PREFIX = 's9=';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export interface SharedProject {
  name: string;
  files: ProjectFiles;
}

/** Encodes a project into a compressed URL fragment — share links never touch a server. */
export function encodeProject(project: SharedProject): string {
  return PREFIX + toBase64Url(zlibSync(strToU8(JSON.stringify({ v: 1, ...project })), { level: 9 }));
}

export function decodeProject(hash: string): SharedProject | undefined {
  const fragment = hash.replace(/^#/, '');
  if (!fragment.startsWith(PREFIX)) return undefined;
  try {
    const data = JSON.parse(strFromU8(unzlibSync(fromBase64Url(fragment.slice(PREFIX.length))))) as { v: number; name?: string; files?: unknown };
    if (data.v !== 1 || typeof data.files !== 'object' || !data.files) return undefined;
    const files: ProjectFiles = {};
    for (const [path, contents] of Object.entries(data.files as Record<string, unknown>)) if (typeof contents === 'string') files[path] = contents;
    return { name: data.name ?? 'Shared app', files };
  } catch {
    return undefined;
  }
}

export function shareUrl(project: SharedProject, base: string): string {
  return `${base.split('#')[0]}#${encodeProject(project)}`;
}
