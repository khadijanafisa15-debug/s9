import { browserStore, readJson, type KeyValueStore } from './storage';

/** Pro features unlocked by an active Polar.sh license key. */
export type ProFeature = 'custom-domain' | 'github-push' | 'white-label';
export const PRO_FEATURES: Record<ProFeature, string> = {
  'custom-domain': 'Custom domain export',
  'github-push': 'Push to GitHub',
  'white-label': 'Remove "Built with S9" badge',
};

export type LicenseStatus = 'granted' | 'revoked' | 'disabled';

export interface StoredLicense {
  key: string;
  displayKey: string;
  activationId?: string;
  status: LicenseStatus;
  expiresAt: string | null;
  validatedAt: number;
}

export interface PolarConfig {
  organizationId: string;
  apiUrl?: string;
  benefitId?: string;
  /** Whether the license benefit uses device activations (default true). */
  useActivations?: boolean;
  fetch?: typeof fetch;
  store?: KeyValueStore;
  now?: () => number;
  label?: string;
}

export class LicenseError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'LicenseError';
  }
}

const STORAGE_KEY = 's9.license.v1';
const REVALIDATE_AFTER_MS = 24 * 60 * 60 * 1000;
/** Pro keeps working offline for a week after the last successful validation. */
const OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

export function isLicenseActive(license: StoredLicense | undefined, now = Date.now()): boolean {
  if (!license || license.status !== 'granted') return false;
  if (license.expiresAt && Date.parse(license.expiresAt) <= now) return false;
  return now - license.validatedAt <= OFFLINE_GRACE_MS;
}

export function maskKey(key: string): string {
  return key.length <= 8 ? '****' : `****-${key.slice(-4)}`;
}

/**
 * Client for Polar's public customer-portal license key endpoints (no secret required):
 * POST /v1/customer-portal/license-keys/{activate,validate,deactivate}.
 */
export class PolarLicenseClient {
  private readonly apiUrl: string;
  private readonly store: KeyValueStore;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly config: PolarConfig) {
    this.apiUrl = (config.apiUrl ?? 'https://api.polar.sh').replace(/\/$/, '');
    this.store = config.store ?? browserStore();
    this.fetchImpl = config.fetch ?? ((...args) => fetch(...args));
    this.now = config.now ?? Date.now;
  }

  get configured(): boolean {
    return Boolean(this.config.organizationId);
  }

  load(): StoredLicense | undefined {
    return readJson<StoredLicense>(this.store, STORAGE_KEY);
  }

  isPro(): boolean {
    return isLicenseActive(this.load(), this.now());
  }

  private async post<T>(path: string, body: Record<string, unknown>): Promise<T | undefined> {
    if (!this.configured) throw new LicenseError('Polar is not configured: set VITE_POLAR_ORGANIZATION_ID.');
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.apiUrl}/v1/customer-portal/license-keys/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ organization_id: this.config.organizationId, ...body }),
      });
    } catch {
      throw new LicenseError('Could not reach Polar. Check your connection and try again.');
    }
    if (response.status === 204) return undefined;
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      const detail = typeof json.detail === 'string' ? json.detail : Array.isArray(json.detail) ? 'Invalid license key format.' : undefined;
      const fallback = response.status === 404 ? 'License key not found, revoked or expired.' : response.status === 403 ? 'License key cannot be activated (limit reached, revoked or expired).' : `Polar returned HTTP ${response.status}.`;
      throw new LicenseError(detail ?? fallback, response.status);
    }
    return json as T;
  }

  /** Activates (if activations are enabled) and validates a key, then persists it locally. */
  async activate(rawKey: string): Promise<StoredLicense> {
    const key = rawKey.trim();
    if (!key) throw new LicenseError('Enter a license key.');
    let activationId: string | undefined;
    if (this.config.useActivations !== false) {
      const activation = await this.post<{ id: string }>('activate', { key, label: this.config.label ?? defaultLabel() });
      activationId = activation?.id;
    }
    return this.validateKey(key, activationId);
  }

  private async validateKey(key: string, activationId?: string): Promise<StoredLicense> {
    const result = await this.post<{ status: LicenseStatus; expires_at: string | null; display_key?: string }>('validate', {
      key,
      ...(activationId ? { activation_id: activationId } : {}),
      ...(this.config.benefitId ? { benefit_id: this.config.benefitId } : {}),
    });
    if (!result) throw new LicenseError('Empty response from Polar.');
    const license: StoredLicense = {
      key,
      displayKey: result.display_key ?? maskKey(key),
      activationId,
      status: result.status,
      expiresAt: result.expires_at ?? null,
      validatedAt: this.now(),
    };
    if (!isLicenseActive(license, this.now())) {
      throw new LicenseError(license.status !== 'granted' ? `License key is ${license.status}.` : 'License key has expired.');
    }
    this.store.setItem(STORAGE_KEY, JSON.stringify(license));
    return license;
  }

  /** Re-validates a stored key at most once a day; revoked/expired keys are cleared. */
  async refresh({ force = false } = {}): Promise<StoredLicense | undefined> {
    const stored = this.load();
    if (!stored) return undefined;
    if (!force && this.now() - stored.validatedAt < REVALIDATE_AFTER_MS) return stored;
    try {
      return await this.validateKey(stored.key, stored.activationId);
    } catch (error) {
      if (error instanceof LicenseError && error.status !== undefined) {
        this.store.removeItem(STORAGE_KEY);
        return undefined;
      }
      return stored; // offline: keep the grace period
    }
  }

  async deactivate(): Promise<void> {
    const stored = this.load();
    this.store.removeItem(STORAGE_KEY);
    if (stored?.activationId) {
      await this.post('deactivate', { key: stored.key, activation_id: stored.activationId }).catch(() => undefined);
    }
  }
}

function defaultLabel(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown';
  const browser = /Firefox\//.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `S9 Studio · ${browser}`;
}

export function createLicenseClientFromEnv(): PolarLicenseClient {
  const env = import.meta.env;
  return new PolarLicenseClient({
    organizationId: env.VITE_POLAR_ORGANIZATION_ID ?? '',
    apiUrl: env.VITE_POLAR_API_URL,
    benefitId: env.VITE_POLAR_BENEFIT_ID || undefined,
    useActivations: env.VITE_POLAR_ACTIVATIONS !== 'false',
  });
}
