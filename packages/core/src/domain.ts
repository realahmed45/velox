/** "https://www.Example.co.uk/about" → "example.co.uk". Empty string when it is not a usable domain. */
export function normalizeDomain(input?: string | null): string {
  if (!input) return '';
  let s = input.trim().toLowerCase();
  if (!s) return '';
  try {
    if (!/^[a-z]+:\/\//.test(s)) s = `http://${s}`;
    const host = new URL(s).hostname.replace(/^www\./, '');
    return host.includes('.') ? host : '';
  } catch {
    return '';
  }
}
