import type { ProjectFiles } from './types';

export interface ParsedResponse {
  files: ProjectFiles;
  deleted: string[];
  explanation: string;
}

const FILE_TAG = /<s9-file\s+path\s*=\s*["']([^"']+)["']\s*>([\s\S]*?)<\/s9-file>/g;
const DELETE_TAG = /<s9-delete\s+path\s*=\s*["']([^"']+)["']\s*\/?>(?:\s*<\/s9-delete>)?/g;
const FENCED_FILE = /```[\w+-]*[ \t]+(?:(?:file|path|title|filename)=)?["']?([\w@.\-/]+\.[\w]+)["']?[^\n]*\n([\s\S]*?)\n?```/g;

/** Rejects paths that escape the project or touch dependencies. */
export function sanitizePath(raw: string): string | undefined {
  const parts: string[] = [];
  for (const part of raw.trim().replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') return undefined;
    parts.push(part);
  }
  const path = parts.join('/');
  if (!path || path.startsWith('node_modules/') || path.startsWith('.git/')) return undefined;
  return path;
}

function cleanContents(raw: string): string {
  let text = raw.replace(/^\r?\n/, '');
  const fenced = /^\s*```[^\n]*\n([\s\S]*?)\n?```\s*$/.exec(text);
  if (fenced) text = fenced[1]!;
  text = text.replace(/\s+$/, '');
  return `${text}\n`;
}

/** Extracts file writes/deletes from an LLM response (S9 tag format, with fenced-block fallback). */
export function parseResponse(text: string): ParsedResponse {
  const files: ProjectFiles = {};
  const deleted: string[] = [];
  let rest = text;

  const tagMatches = [...text.matchAll(FILE_TAG)];
  if (tagMatches.length) {
    for (const [, rawPath, body] of tagMatches) {
      const path = sanitizePath(rawPath!);
      if (path) files[path] = cleanContents(body!);
    }
    rest = rest.replace(FILE_TAG, '');
  } else {
    for (const [, rawPath, body] of text.matchAll(FENCED_FILE)) {
      const path = sanitizePath(rawPath!);
      if (path) files[path] = cleanContents(body!);
    }
    if (Object.keys(files).length) rest = rest.replace(FENCED_FILE, '');
  }
  for (const [, rawPath] of text.matchAll(DELETE_TAG)) {
    const path = sanitizePath(rawPath!);
    if (path && !(path in files)) deleted.push(path);
  }
  rest = rest.replace(DELETE_TAG, '');
  return { files, deleted, explanation: rest.replace(/\n{3,}/g, '\n\n').trim() };
}

/** While streaming: the file currently being written and the files already completed. */
export function streamProgress(partial: string): { writing?: string; completed: string[] } {
  const completed = [...partial.matchAll(FILE_TAG)].map((m) => m[1]!);
  const opens = [...partial.matchAll(/<s9-file\s+path\s*=\s*["']([^"']+)["']\s*>/g)].map((m) => m[1]!);
  return { writing: opens.length > completed.length ? opens[opens.length - 1] : undefined, completed };
}

/** Explanation text streamed so far (everything outside file blocks). */
export function streamExplanation(partial: string): string {
  return partial
    .replace(FILE_TAG, '')
    .replace(/<s9-file[\s\S]*$/, '')
    .replace(DELETE_TAG, '')
    .trim();
}
