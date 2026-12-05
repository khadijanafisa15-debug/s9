export type ProjectFiles = Record<string, string>;

export interface Diagnostic {
  source: 'typescript' | 'build' | 'runtime';
  message: string;
  file?: string;
  line?: number;
  column?: number;
  code?: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  signal?: AbortSignal;
  /** Receives streamed text deltas as they arrive. */
  onToken?: (delta: string) => void;
  temperature?: number;
}

export interface LLMProvider {
  readonly id: ProviderId;
  readonly model: string;
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<string>;
}

export type ProviderId = 'ollama' | 'openai' | 'anthropic' | 'gemini';

export interface ProviderConfig {
  provider: ProviderId;
  model: string;
  /** Required for BYOK providers; ignored by Ollama. */
  apiKey?: string;
  /** Override the API base URL (e.g. remote Ollama or an OpenAI-compatible gateway). */
  baseUrl?: string;
  maxTokens?: number;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Anything that can type-check + build (+ optionally smoke-test) a project. */
export interface Verifier {
  verify(files: ProjectFiles): Promise<{ ok: boolean; diagnostics: Diagnostic[] }>;
}
