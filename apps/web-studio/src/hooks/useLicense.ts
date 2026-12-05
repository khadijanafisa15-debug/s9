import { useCallback, useEffect, useState } from 'react';
import { isLicenseActive, type PolarLicenseClient, type ProFeature, type StoredLicense } from '../lib/license';

export function useLicense(client: PolarLicenseClient) {
  const [license, setLicense] = useState<StoredLicense | undefined>(() => client.load());
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!client.configured) return;
    void client.refresh().then(setLicense);
  }, [client]);

  const activate = useCallback(
    async (key: string) => {
      setPending(true);
      setError(undefined);
      try {
        setLicense(await client.activate(key));
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return false;
      } finally {
        setPending(false);
      }
    },
    [client],
  );

  const deactivate = useCallback(async () => {
    await client.deactivate();
    setLicense(undefined);
  }, [client]);

  const isPro = isLicenseActive(license);
  const can = useCallback((_feature: ProFeature) => isPro, [isPro]);

  return { license, isPro, can, activate, deactivate, error, pending, configured: client.configured };
}

export type LicenseState = ReturnType<typeof useLicense>;
