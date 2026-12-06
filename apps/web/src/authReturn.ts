export function authReturn(search: string, appSlug?: string): string | null {
  const destination = new URLSearchParams(search).get('returnTo');
  if (!destination?.startsWith('/') || destination.startsWith('//') || /[\\\u0000-\u001f]/.test(destination)) return null;

  const origin = window.location.origin;
  const url = new URL(destination, origin);
  if (url.origin !== origin || url.pathname.startsWith('//')) return null;
  if (appSlug && url.pathname.split('/')[1] !== appSlug) return null;

  return url.pathname + url.search + url.hash;
}
