export interface RegistryInfo {
  maintainers: number;
  published: string | null; // when the installed version was published
  deprecated: boolean;
}

export function parseRegistryDoc(doc: any, version: string): RegistryInfo {
  return {
    maintainers: Array.isArray(doc.maintainers) ? doc.maintainers.length : 0,
    published: doc.time?.[version] ?? null,
    deprecated: Boolean(doc.versions?.[version]?.deprecated),
  };
}

/** null for a package whose request failed. Uses npm's configured registry when run through npx. */
export async function fetchRegistry(
  pkgs: { name: string; version: string }[],
  concurrency = 8,
): Promise<Map<string, RegistryInfo | null>> {
  const base = (process.env.npm_config_registry ?? 'https://registry.npmjs.org/').replace(/\/?$/, '/');
  const out = new Map<string, RegistryInfo | null>();
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < pkgs.length) {
      const { name, version } = pkgs[next++];
      try {
        const res = await fetch(base + name.replace('/', '%2F'), { signal: AbortSignal.timeout(10_000) });
        out.set(name, res.ok ? parseRegistryDoc(await res.json(), version) : null);
      } catch {
        out.set(name, null);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return out;
}
