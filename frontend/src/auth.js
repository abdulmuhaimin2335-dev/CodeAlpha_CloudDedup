import { authority, domain, clientId } from "./config.js";

// Only the short-lived redirect state survives navigation. Tokens stay in memory.
export function createAuth(oidc, browser = window) {
  const origin = browser.location.origin;
  if (!origin.startsWith("https://") && (import.meta.production || origin !== "http://localhost:3000")) {
    throw new Error("Open CloudDedup over HTTPS.");
  }
  const redirect = origin + "/";
  const client = new oidc.OidcClient({
    authority, client_id: clientId, redirect_uri: redirect,
    response_type: "code", scope: "openid email", disablePKCE: false, filterProtocolClaims: false,
    staleStateAgeInSeconds: 900, requestTimeoutInSeconds: 20,
    stateStore: new oidc.WebStorageStateStore({ store: browser.sessionStorage }),
    metadata: {
      issuer: authority,
      authorization_endpoint: domain + "/oauth2/authorize",
      token_endpoint: domain + "/oauth2/token"
    }
  });
  let session;
  function accessToken() {
    if (!session || session.expires_at <= Date.now() / 1000 + 10) {
      session = undefined;
      return null;
    }
    return session.access_token;
  }
  return {
    accessToken,
    clear() { session = undefined; },
    async login() {
      await client.clearStaleState();
      const request = await client.createSigninRequest({ nonce: crypto.randomUUID() });
      browser.location.assign(request.url);
    },
    async finishLogin() {
      const url = new URL(browser.location.href);
      if (!url.searchParams.has("code") && !url.searchParams.has("error")) return false;
      session = undefined;
      browser.history.replaceState(null, "", "/");
      try {
        if (url.searchParams.getAll("state").length !== 1 ||
            url.searchParams.getAll("code").length > 1 ||
            (url.searchParams.has("code") && url.searchParams.has("error"))) {
          throw new Error();
        }
        await client.clearStaleState();
        const result = await client.processSigninResponse(url.href);
        if (!result.access_token || !result.id_token || !Number.isFinite(result.expires_at) ||
            result.profile.iss !== authority || result.profile.aud !== clientId ||
            result.profile.token_use !== "id" || !(result.profile.exp > Date.now()/1000)) {
          throw new Error();
        }
        session = { access_token: result.access_token, expires_at: result.expires_at };
        if (!accessToken()) throw new Error();
        return true;
      } catch {
        throw new Error("Sign-in failed or expired. Please sign in again.");
      }
    },
    logout() {
      session = undefined;
      const params = new URLSearchParams({ client_id: clientId, logout_uri: redirect });
      browser.location.assign(domain + "/logout?" + params);
    }
  };
}

