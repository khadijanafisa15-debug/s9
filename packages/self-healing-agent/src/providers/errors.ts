import type { ProviderId } from '../types';

export class ProviderError extends Error {
  constructor(
    readonly provider: ProviderId,
    message: string,
    readonly status?: number,
  ) {
    super(`[${provider}] ${message}`);
    this.name = 'ProviderError';
  }
}

export async function ensureOk(provider: ProviderId, response: Response): Promise<Response> {
  if (response.ok) return response;
  let detail = response.statusText;
  try {
    const text = await response.text();
    try {
      const json = JSON.parse(text);
      detail = json?.error?.message ?? json?.error ?? json?.message ?? text;
    } catch {
      detail = text || detail;
    }
  } catch {
    /* ignore */
  }
  const hint =
    response.status === 401 || response.status === 403
      ? ' — check your API key'
      : provider === 'ollama' && response.status === 404
        ? ' — is the model pulled? (`ollama pull <model>`)'
        : '';
  throw new ProviderError(provider, `HTTP ${response.status}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}${hint}`, response.status);
}
