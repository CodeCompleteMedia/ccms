// Minimal PKCE login shell for CCMS editor SPA.
//
// Flow:
//   1. Read window.__CCMS_CONFIG (set in index.astro from build-time env vars)
//   2. If URL contains ?code=, exchange for tokens
//   3. Else if a stored token exists, render signed-in
//   4. Else render the sign-in button
//
// Tokens live in sessionStorage and clear on tab close. That's the right
// scope for a Phase 0.5 shell — Phase 1 will replace this with the
// production tenant picker + token refresh.

const STORAGE_KEYS = {
  accessToken: "ccms-access-token",
  idToken: "ccms-id-token",
  refreshToken: "ccms-refresh-token",
  pkceVerifier: "ccms-pkce-verifier",
};

const app = document.getElementById("app");

main().catch((err) => {
  console.error(err);
  renderError(`Unexpected error: ${err.message}`);
});

async function main() {
  const config = loadConfig();
  if (!config) return;

  const params = new URLSearchParams(window.location.search);
  if (params.get("error")) {
    renderError(`Cognito returned: ${params.get("error_description") || params.get("error")}`);
    return;
  }

  if (params.has("code")) {
    await handleCallback(config, params.get("code"));
    return;
  }

  const token = sessionStorage.getItem(STORAGE_KEYS.accessToken);
  if (token) {
    renderSignedIn(token);
    return;
  }

  renderSignIn(config);
}

function loadConfig() {
  const cfg = window.__CCMS_CONFIG;
  if (!cfg || !cfg.cognitoDomain || !cfg.cognitoClientId) {
    renderError(
      "window.__CCMS_CONFIG missing cognitoDomain or cognitoClientId. The build-time env vars (PUBLIC_COGNITO_DOMAIN, PUBLIC_COGNITO_CLIENT_ID) likely weren't set during astro build."
    );
    return null;
  }
  return cfg;
}

async function handleCallback(config, code) {
  const verifier = sessionStorage.getItem(STORAGE_KEYS.pkceVerifier);
  if (!verifier) {
    renderError("PKCE verifier missing from sessionStorage. Try signing in again.");
    return;
  }

  const tokenUrl = `https://${config.cognitoDomain}/oauth2/token`;
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: config.cognitoClientId,
    code,
    redirect_uri: callbackUrl(),
    code_verifier: verifier,
  });

  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!response.ok) {
    const text = await response.text();
    renderError(`Token exchange failed (${response.status}): ${text}`);
    return;
  }

  const tokens = await response.json();
  sessionStorage.setItem(STORAGE_KEYS.accessToken, tokens.access_token);
  if (tokens.id_token) sessionStorage.setItem(STORAGE_KEYS.idToken, tokens.id_token);
  if (tokens.refresh_token) sessionStorage.setItem(STORAGE_KEYS.refreshToken, tokens.refresh_token);
  sessionStorage.removeItem(STORAGE_KEYS.pkceVerifier);

  // Strip ?code= and ?state= from URL
  window.history.replaceState({}, "", "/");
  renderSignedIn(tokens.access_token);
}

function renderSignIn(config) {
  app.dataset.state = "signed-out";
  app.innerHTML = "";
  const btn = document.createElement("button");
  btn.textContent = "Sign in with Cognito";
  btn.onclick = () => beginPkce(config);
  app.appendChild(btn);
}

function renderSignedIn(accessToken) {
  app.dataset.state = "signed-in";
  app.innerHTML = "";

  let email = "";
  try {
    const idToken = sessionStorage.getItem(STORAGE_KEYS.idToken);
    if (idToken) {
      const payload = JSON.parse(atob(idToken.split(".")[1]));
      email = payload.email || payload["cognito:username"] || payload.sub || "";
    }
  } catch {
    // ignore decode errors
  }

  const greeting = document.createElement("p");
  greeting.textContent = email ? `Signed in as ${email}` : "Signed in";
  app.appendChild(greeting);

  const tokenDetails = document.createElement("details");
  tokenDetails.innerHTML = `<summary>Access token (truncated)</summary><p><code>${escapeHtml(accessToken.slice(0, 80))}…</code></p>`;
  app.appendChild(tokenDetails);

  const out = document.createElement("button");
  out.className = "secondary";
  out.textContent = "Sign out";
  out.onclick = () => {
    for (const k of Object.values(STORAGE_KEYS)) sessionStorage.removeItem(k);
    window.location.reload();
  };
  app.appendChild(out);
}

function renderError(message) {
  app.dataset.state = "error";
  app.innerHTML = "";
  const p = document.createElement("p");
  p.className = "error";
  p.textContent = message;
  app.appendChild(p);
}

async function beginPkce(config) {
  const verifier = randomVerifier(64);
  sessionStorage.setItem(STORAGE_KEYS.pkceVerifier, verifier);
  const challenge = await sha256Base64Url(verifier);

  const url = new URL(`https://${config.cognitoDomain}/oauth2/authorize`);
  url.searchParams.set("client_id", config.cognitoClientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("redirect_uri", callbackUrl());
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");

  window.location.assign(url.toString());
}

function callbackUrl() {
  return `${window.location.origin}/`;
}

function randomVerifier(length) {
  const charset = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => charset[b % charset.length]).join("");
}

async function sha256Base64Url(input) {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
