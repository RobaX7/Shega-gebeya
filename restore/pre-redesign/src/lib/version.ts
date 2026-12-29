// Version is injected at build time by the GitHub workflow.
// Local dev falls back to '1.0.0-dev'.
export const APP_VERSION =
  (import.meta.env.VITE_APP_VERSION as string) || '1.0.0-dev';

export function compareVersions(a: string, b: string): number {
  // Strip any -suffix like '1.0.5-dev' → '1.0.5'
  const clean = (v: string) => v.split('-')[0];
  const pa = clean(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = clean(b).split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}
