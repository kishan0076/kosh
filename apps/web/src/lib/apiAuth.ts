import { API_BASE } from "@/data/api";
import { getSessionTokenSync, isNative } from "./native";

/**
 * The signed-in session on every request to the Kosh API, in the native app too.
 *
 * On the web the browser attaches the httpOnly session cookie to every request to the API by itself, so
 * any fetch to API_BASE is signed in. The native app has no cookie session: it holds a Bearer token, and
 * only api.ts's req() added it by hand. Every other direct fetch (Drive, Drive V2, GitHub, the Secure
 * Vault, local-storage uploads) went out signed out and failed with 401 in the app only.
 *
 * withApiAuth makes the token ride along the way the cookie does: a request to the API that doesn't
 * already carry an Authorization header gets the session's. Anything else (Google's upload endpoint,
 * presigned R2 URLs, other sites) is passed through untouched.
 */
export function withApiAuth(base: typeof fetch, apiBase: string, getToken: () => string | null): typeof fetch {
  return (input, init) => {
    const token = getToken();
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!token || !isApiUrl(url, apiBase)) return base(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (headers.has("Authorization")) return base(input, init);
    headers.set("Authorization", `Bearer ${token}`);
    return base(input, { ...init, headers });
  };
}

function isApiUrl(url: string, apiBase: string): boolean {
  return url === apiBase || url.startsWith(`${apiBase}/`) || url.startsWith(`${apiBase}?`);
}

/** Call once at startup (main.tsx). A no-op on the web, where the session cookie already does this. */
export function installNativeApiAuth(): void {
  if (!isNative || !API_BASE) return;
  window.fetch = withApiAuth(window.fetch.bind(window), API_BASE, getSessionTokenSync);
}
