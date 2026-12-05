import { describe, expect, it, vi } from 'vitest';
import { isLicenseActive, LicenseError, maskKey, PolarLicenseClient } from '../src/lib/license';
import { memoryStore } from '../src/lib/storage';

const NOW = Date.parse('2026-06-01T00:00:00Z');
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function setup(responses: Response[], extra: Partial<ConstructorParameters<typeof PolarLicenseClient>[0]> = {}) {
  const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => responses.shift() ?? json(500, {}));
  let now = NOW;
  const store = memoryStore();
  const client = new PolarLicenseClient({ organizationId: 'org_1', fetch: fetch as unknown as typeof globalThis.fetch, store, now: () => now, label: 'test', ...extra });
  return { client, fetch, store, advance: (ms: number) => (now += ms) };
}
const body = (call: unknown[]) => JSON.parse((call[1] as RequestInit).body as string);

describe('PolarLicenseClient', () => {
  it('activates then validates against the public customer-portal endpoints', async () => {
    const { client, fetch } = setup([json(200, { id: 'act_1' }), json(200, { status: 'granted', expires_at: null, display_key: '****-ABCD' })], { benefitId: 'ben_1' });
    const license = await client.activate('  S9-KEY-ABCD ');
    expect(fetch.mock.calls[0]![0]).toBe('https://api.polar.sh/v1/customer-portal/license-keys/activate');
    expect(body(fetch.mock.calls[0]!)).toEqual({ organization_id: 'org_1', key: 'S9-KEY-ABCD', label: 'test' });
    expect(fetch.mock.calls[1]![0]).toBe('https://api.polar.sh/v1/customer-portal/license-keys/validate');
    expect(body(fetch.mock.calls[1]!)).toEqual({ organization_id: 'org_1', key: 'S9-KEY-ABCD', activation_id: 'act_1', benefit_id: 'ben_1' });
    expect(license).toMatchObject({ displayKey: '****-ABCD', activationId: 'act_1', status: 'granted' });
    expect(client.isPro()).toBe(true);
  });

  it('skips activation when the benefit has no activation limit', async () => {
    const { client, fetch } = setup([json(200, { status: 'granted', expires_at: null })], { useActivations: false });
    await client.activate('KEY-1234');
    expect(fetch).toHaveBeenCalledOnce();
    expect(body(fetch.mock.calls[0]!)).not.toHaveProperty('activation_id');
  });

  it('surfaces Polar errors and does not persist invalid keys', async () => {
    const { client } = setup([json(404, { detail: 'License key not found' })]);
    await expect(client.activate('bad')).rejects.toThrow('License key not found');
    expect(client.isPro()).toBe(false);

    const limit = setup([json(403, {})]);
    await expect(limit.client.activate('x')).rejects.toMatchObject({ status: 403, message: expect.stringContaining('limit') });
  });

  it('rejects revoked or expired keys', async () => {
    const revoked = setup([json(200, { id: 'a' }), json(200, { status: 'revoked', expires_at: null })]);
    await expect(revoked.client.activate('k')).rejects.toThrow('revoked');
    const expired = setup([json(200, { id: 'a' }), json(200, { status: 'granted', expires_at: '2026-01-01T00:00:00Z' })]);
    await expect(expired.client.activate('k')).rejects.toThrow('expired');
  });

  it('requires configuration and a key', async () => {
    const { client } = setup([], { organizationId: '' });
    expect(client.configured).toBe(false);
    await expect(client.activate('k')).rejects.toBeInstanceOf(LicenseError);
    await expect(setup([]).client.activate('   ')).rejects.toThrow('Enter a license key');
  });

  it('revalidates daily, clears revoked keys and keeps working offline during the grace period', async () => {
    const { client, fetch, advance } = setup([json(200, { id: 'a' }), json(200, { status: 'granted', expires_at: null })]);
    await client.activate('k');
    advance(60_000);
    await client.refresh();
    expect(fetch).toHaveBeenCalledTimes(2); // cached

    advance(25 * 3600_000);
    fetch.mockRejectedValueOnce(new TypeError('offline'));
    expect(await client.refresh()).toBeDefined();
    expect(client.isPro()).toBe(true);

    advance(7 * 24 * 3600_000);
    expect(client.isPro()).toBe(false); // grace period over

    fetch.mockResolvedValueOnce(json(404, { detail: 'revoked' }));
    expect(await client.refresh()).toBeUndefined();
    expect(client.load()).toBeUndefined();
  });

  it('deactivates the device activation', async () => {
    const { client, fetch } = setup([json(200, { id: 'act_9' }), json(200, { status: 'granted', expires_at: null }), new Response(null, { status: 204 })]);
    await client.activate('k');
    await client.deactivate();
    expect(fetch.mock.calls[2]![0]).toMatch(/license-keys\/deactivate$/);
    expect(body(fetch.mock.calls[2]!)).toEqual({ organization_id: 'org_1', key: 'k', activation_id: 'act_9' });
    expect(client.isPro()).toBe(false);
  });
});

describe('license helpers', () => {
  it('masks keys and evaluates activity', () => {
    expect(maskKey('ABCDEFGHIJ1234')).toBe('****-1234');
    expect(maskKey('short')).toBe('****');
    expect(isLicenseActive(undefined)).toBe(false);
    expect(isLicenseActive({ key: 'k', displayKey: 'k', status: 'granted', expiresAt: null, validatedAt: NOW }, NOW)).toBe(true);
    expect(isLicenseActive({ key: 'k', displayKey: 'k', status: 'disabled', expiresAt: null, validatedAt: NOW }, NOW)).toBe(false);
  });
});
