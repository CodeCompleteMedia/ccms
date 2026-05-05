# CCMS Phase 1 — Implementation Checklist

Phase 1 of [CCMS-AWS-SPEC.md](CCMS-AWS-SPEC.md): single tenant, hardcoded, Week 3–4. Brings up the full content + render + edit loop for one hardcoded tenant. Multi-tenancy lights up in Phase 3 — schema is multi-tenant from day 1, but `tenantId = 'default'` is hardcoded throughout.

**Build order:** §1 (foundational code) blocks everything. §2 and §3 can run in parallel once §1 lands. §4 needs §2. §5 needs §1 + §3. §6 needs all prior.

**Who does what.** Items are tagged:

- 🔒 **[Operator]** — requires a human in the AWS console (or making a security/billing decision). An agent cannot do these and should not attempt to. The operator completes the action manually, then provides any required values back to the agent (typically via `packages/infra/.env.local` or Parameter Store).
- 🤖 **[Agent]** — fully agent-doable: code edits, file writes, `sst deploy` runs, test execution. The agent should not need operator intervention beyond initial credentials.
- 🤝 **[Mixed]** — operator does part (e.g., domain registration, ACM cert validation that requires DNS clicks at the registrar), agent does the rest.

When an item is 🔒 [Operator], it includes (a) explicit operator instructions and (b) a separate **agent-verifiable check** the agent can run *after* the operator reports completion, so the agent never has to take the operator's word for it.

---

## 0. Prerequisites (Phase 0 must be complete)

- [ ] **0.1** 🔒 [Operator] **AWS Organizations + dev account set up.**
  - **Operator steps:** Create a standalone AWS account (preserves Free Tier credits per [§8.3](CCMS-AWS-SPEC.md#83-environments)). Either keep standalone for the build phase, or join an existing Organization — but only after burning the credits if applicable. Provide the agent with: account ID, primary region (recommended `us-west-2` or `eu-west-1`).
  - **Agent-verifiable check:** `aws sts get-caller-identity --profile ccms-dev` returns the expected account ID.

- [ ] **0.2** 🔒 [Operator] **GitHub Actions OIDC role configured.**
  - **Why operator-only:** creating an IAM role and trust policy is a security/permissions change that an agent must not make. Trust policy decisions (which GitHub repos and refs can assume the role) require explicit operator authorization.
  - **Operator steps:**
    1. **Create OIDC identity provider** in AWS IAM (one-time per account):
       - Provider URL: `https://token.actions.githubusercontent.com`
       - Audience: `sts.amazonaws.com`
       - Thumbprint: AWS auto-fetches; verify against [GitHub's documented values](https://docs.github.com/en/actions/deployment/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services#adding-the-identity-provider-to-aws).
    2. **Create IAM role** named `github-actions-deployer` with this trust policy (replace `<ACCOUNT_ID>`, `<ORG>`, `<REPO>`):
       ```json
       {
         "Version": "2012-10-17",
         "Statement": [{
           "Effect": "Allow",
           "Principal": { "Federated": "arn:aws:iam::<ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com" },
           "Action": "sts:AssumeRoleWithWebIdentity",
           "Condition": {
             "StringEquals": { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
             "StringLike":  { "token.actions.githubusercontent.com:sub": "repo:<ORG>/<REPO>:ref:refs/heads/main" }
           }
         }]
       }
       ```
       Restrict `sub` to `refs/heads/main` initially; widen to PR refs only if a feature branch needs to deploy to dev.
    3. **Attach permissions** per [§8.2](CCMS-AWS-SPEC.md#82-oidc-role): `cloudformation:*` on stacks matching `ccms-*`, IAM `PassRole` to Lambda execution roles, S3 write on the deploy artifact bucket, Parameter Store read under `/ccms/`.
    4. **Provide the role ARN to the agent** in `packages/infra/.env.local` as `AWS_DEPLOY_ROLE_ARN=arn:aws:iam::<ACCOUNT_ID>:role/github-actions-deployer`. The agent reads this when scaffolding the GitHub Actions workflow file.
  - **Agent-verifiable check (run after operator completes):**
    1. Agent writes a minimal `.github/workflows/smoke-oidc.yml` that requests an OIDC token and runs `aws sts get-caller-identity`.
    2. Trigger via `gh workflow run smoke-oidc.yml` and tail with `gh run watch`.
    3. Pass condition: workflow exits 0 and the step output shows the assumed-role ARN matches `AWS_DEPLOY_ROLE_ARN`. Failure mode (role not assumed): logs show `Could not assume role with OIDC` — agent surfaces this back to the operator with the exact error.

- [ ] **0.3** 🤖 [Agent] **SST v3 skeleton in [packages/infra/](packages/infra/).**
  - Agent writes `sst.config.ts` + minimal stack file. `sst deploy --stage dev` produces an empty CloudFormation stack named `ccms-dev`.
  - Depends on 0.1 + 0.2 being complete (agent needs the role ARN and account credentials).

- [ ] **0.4** 🤝 [Mixed] **Empty resources provisioned.**
  - 🤖 Agent: provisions DDB single table `ccms-prod` (PITR on, streams off), S3 buckets (media, assets, editor SPA), Cognito user pool — all via SST stack code.
  - 🔒 Operator: registers `your-agency.com` apex domain (or provides existing one) and validates the ACM cert for `auth.your-agency.com` if Cognito's hosted UI custom domain is used — DNS clicks at the registrar are unavoidable. Provide hosted-zone ID back to the agent.
  - **Agent-verifiable check:** `aws dynamodb describe-table --table-name ccms-prod` returns `ACTIVE`; equivalent checks for buckets and pool.

- [ ] **0.5** 🤝 [Mixed] **SPA login shell deployed at `cms.your-agency.com`.**
  - 🔒 Operator: confirms domain ownership; provides hosted-zone ID (covered by 0.4 if same domain).
  - 🤖 Agent: deploys SPA bundle, configures Cognito hosted UI domain, wires PKCE redirect.
  - **Agent-verifiable check:** Playwright test visits `https://cms.your-agency.com`, completes Cognito login with a seeded test user, asserts redirect lands on `/` with a valid access token in storage.

- [ ] **0.6** 🤖 [Agent] **`ContentSource` interface extended with `create`/`delete`** in [packages/core/src/content-source.ts](packages/core/src/content-source.ts). Existing methods unchanged.

- [ ] **0.7** 🤖 [Agent] [packages/core/src/sources/collections.ts](packages/core/src/sources/collections.ts) updated to implement the new methods. Existing tests still pass; new tests cover create/delete.

---

## 1. Foundational code (in monorepo, no AWS deploys)

- [ ] **1.1 `dynamoSource` adapter**
  - File: `packages/core/src/sources/dynamo.ts` (new)
  - Implements all five `ContentSource` methods: `get`, `list`, `update`, `create`, `delete`.
  - Constructor: `createDynamoSource({ tableName, tenantId, mode: 'readonly' | 'readwrite' })`. `mode === 'readonly'` makes `update`/`create`/`delete` throw `ReadOnlySourceError` (already exported from core).
  - Internal `withTenant(fn)` helper prepends `TENANT#${tenantId}` to all PK arguments. **All DDB calls go through this helper, no exceptions.**
  - SK conventions per [§4.4](CCMS-AWS-SPEC.md#44-dynamodb-single-table-entity-model): `PAGE#<slug>`, `COLLECTION#<name>#<id>`.
  - For `list`, use `Query` with `KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)'`.
  - Capabilities: `{ write: mode === 'readwrite', realtime: false }`.
  - Mirror the API shape of [packages/core/src/sources/collections.ts](packages/core/src/sources/collections.ts) — same exported function name pattern, same option object style.
  - **Acceptance:** unit tests pass against [DynamoDB Local](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.html) in CI; readonly mode throws on writes.

- [ ] **1.2 `apiSource` adapter (overlay-only)**
  - File: `packages/overlay/src/sources/api.ts` (new)
  - Implements `ContentSource`. `update`/`create`/`delete` POST to the editor API; `get`/`list` can throw `Error('apiSource is write-only — overlay reads from rendered DOM')`.
  - `update(collection, id, patch)`: `fetch(\`${apiUrl}/content/${id}\`, { method: 'PUT', headers: { Authorization, 'X-CCMS-Tenant': tenant, 'Content-Type': 'application/json' }, body: JSON.stringify({ collection, patch }) })`.
  - Reads from page meta tags at construction time:
    - JWT: `document.querySelector('meta[name="ccms:editor-token"]').content`
    - API URL: `document.querySelector('meta[name="ccms:api-url"]').content`
    - Tenant: `document.documentElement.dataset.ccmsTenant`
  - Capabilities: `{ write: true, realtime: false }`.
  - **Acceptance:** unit tests with `fetch-mock`; integration test with running editor API.

- [ ] **1.3 Lint rule against raw DDB SDK imports**
  - Add a custom lint rule (Biome `no-restricted-imports` or equivalent) that errors on imports of `@aws-sdk/client-dynamodb` or `@aws-sdk/lib-dynamodb` from any file outside `packages/core/src/sources/dynamo.ts` and `packages/server/`.
  - **Acceptance:** `pnpm lint` fails if a developer adds `import { DynamoDBClient } from '@aws-sdk/client-dynamodb'` in any other file.

- [ ] **1.4 Runtime token compilation**
  - File: `packages/tokens/src/runtime.ts` (new)
  - Export `compileTokensForTenant(tenantConfig: TenantConfig): string` — pipes `tenantConfig.tokens` through existing `flattenTokens` then `tokensToCss` (both already exported from [packages/tokens/src/index.ts](packages/tokens/src/index.ts)).
  - The existing build-time `ccmsTokens` integration stays as-is for local dev; this is purely additive for SSR.
  - **Acceptance:** unit test confirms two different tenant configs produce different CSS strings; same tenant config produces stable output (idempotent).

- [ ] **1.5 Production overlay client bundle**
  - File: `packages/overlay/build.config.ts` (or extend existing build script)
  - Output: `packages/overlay/dist/client.js` — ESM, minified, target ~3 KB gzip.
  - Bundle takes a source instance: `mountOverlay({ source: apiSource, mode: 'live' })`. Existing dev integration in [packages/overlay/src/integration.ts](packages/overlay/src/integration.ts) keeps using `collectionsSource`.
  - Build script writes the file with a content hash in the name: `client.<sha8>.js`. The hashed name is exported as a JSON manifest for the SSR Lambda to pick up.
  - **Acceptance:** `dist/client.js` loads in a plain HTML page with a `data-ccms-id` element and binds click handlers; gzip size under 4 KB.

---

## 2. Editor API Lambda (`api.your-agency.com`)

- [ ] **2.1 Lambda handler skeleton**
  - File: `packages/server/api/handler.ts` (new — likely a new `packages/server` package)
  - Behind API Gateway HTTP API with Cognito JWT authorizer attached on all routes except `OPTIONS` and `GET /health`.
  - Routing: hand-rolled switch or itty-router; keep dependencies minimal.
  - Every route handler runs the [§6.2](CCMS-AWS-SPEC.md#62-api-authorization) tenant check **before any DDB access**.
  - **Acceptance:** `GET /health` returns 200 from a deployed Lambda Function URL via API Gateway.

- [ ] **2.2 `GET /content/:slug`**
  - Validates `X-CCMS-Tenant` against `claims.tenants`.
  - Calls `dynamoSource('readonly').get('pages', slug)`.
  - Returns `Entry<T>` JSON.
  - **Acceptance:** valid JWT + matching tenant returns 200 + JSON; mismatched tenant returns 403; missing slug returns 404.

- [ ] **2.3 `PUT /content/:slug` (upsert)**
  - Validates JWT + tenant.
  - Body: `{ collection, data, body? }` matching `Entry<T>` shape minus `id`.
  - Logic: try `update`; if `NotFoundError`, fall back to `create`. Or use a single conditional `PutItem` (preferred — atomic).
  - Writes audit entry: PK `AUDIT#<tenant>#<yyyy-mm>`, SK `<iso-timestamp>#PUT_CONTENT#<sub>`, attrs `{ slug, collection, sub }`.
  - Returns 204 on success.
  - **Acceptance:** `PUT` then `GET` returns the written content; audit entry visible in DDB.

- [ ] **2.4 `POST /content/:slug/publish`**
  - Validates JWT + tenant.
  - Sets `status = 'published'` and `published_at = now()` on the content item.
  - Issues `cloudfront:CreateInvalidation` against the data-plane distribution for paths `/<slug>` and `/`.
  - Writes audit entry.
  - **Acceptance:** after publish, anonymous fetch of `acme.com/<slug>` returns the published version within 60s; CloudFront console shows the invalidation.

- [ ] **2.5 `POST /editor/site-token`**
  - Body: `{ tenant, slug }`.
  - Validates JWT + that tenant is in `claims.tenants`.
  - Mints JWT signed with the API's signing key (use AWS KMS asymmetric key — store key ID in Parameter Store under `/ccms/<env>/editor-jwt-key-id`). Claims: `{ sub, tenant, slug, exp: now+5min, type: 'site-edit' }`.
  - Returns `{ token, redirectUrl: \`https://<tenant-domain>/<slug>?ccms-editor=<token>\` }`. Resolve `<tenant-domain>` from the tenant's DDB config.
  - **Acceptance:** SPA can fetch this, parse the URL, and the SSR Lambda can validate the JWT with the public key.

- [ ] **2.6 CORS configuration**
  - API Gateway `Access-Control-Allow-Origin` reflects request origin if it's `cms.your-agency.com` OR any registered tenant domain (read tenant domain list from DDB at Lambda startup; cache 5 min).
  - Headers: `Access-Control-Allow-Credentials: true`, `Access-Control-Max-Age: 86400`, `Access-Control-Allow-Headers: Authorization, X-CCMS-Tenant, Content-Type`, `Access-Control-Allow-Methods: GET, PUT, POST, DELETE, OPTIONS`.
  - **Acceptance:** inline overlay on `acme.com` POSTs to `api.your-agency.com` without CORS errors after one preflight per session.

---

## 3. SSR Lambda (each tenant domain)

- [ ] **3.1 Build with `astro-sst` adapter**
  - In [packages/web/astro.config.mjs](packages/web/astro.config.mjs) (or wherever the prod Astro app lives), set `adapter: astroSST()`.
  - Add Astro component to `sst.config.ts` pointing at the web package.
  - **Acceptance:** `sst deploy` produces a Lambda Function URL; the URL returns rendered HTML.

- [ ] **3.2 Tenant resolution from `Host` header**
  - File: `packages/web/src/server/tenant-resolver.ts`
  - `getTenantByHost(host: string)`: lowercases and strips `www.`, queries DDB GSI1 (`DOMAIN#<host>` → tenant config).
  - Caches result in module-level `Map<host, { tenant, fetchedAt }>` for container lifetime; TTL ~15 min before re-query (per [§5.5](CCMS-AWS-SPEC.md#55-ssr-lambda-implementation-pattern)).
  - **Acceptance:** cold start hits DDB once; subsequent requests for the same host within the container don't re-query.

- [ ] **3.3 Auth bridge handler**
  - File: `packages/web/src/server/editor-session.ts` → `handleEditorBridge(event, tenant)`.
  - Detects `?ccms-editor=<jwt>` in the URL.
  - Validates JWT signature against the API's KMS public key (cached in Lambda memory after first fetch).
  - Verifies claims: `tenant` matches resolved tenant, `slug` matches request path, `exp` not passed, `type === 'site-edit'`.
  - Generates session ID (32 random bytes, base64url), writes DDB item: PK `SESSION#<id>`, SK `META`, attrs `{ sub, tenant, expiresAt }`, TTL `now + 1h`.
  - Sets cookie via `Set-Cookie` header: `ccms-editor=<id>; Secure; HttpOnly; SameSite=Lax; Path=/; Domain=<host>; Max-Age=3600`.
  - Returns 302 to the URL with `?ccms-editor` removed.
  - **Acceptance:** `GET /about?ccms-editor=<valid-jwt>` returns 302 with `Set-Cookie`; the redirected `/about` request reads the session.

- [ ] **3.4 Editor session detection**
  - `readEditorSession(event, tenant)`: parses `Cookie` header for `ccms-editor`; if present, reads DDB session item, validates not expired, returns `{ sub, tenant }` or null.
  - Caches valid sessions in module-level Map for ~30s to amortize DDB reads on chatty client navigation.
  - **Acceptance:** subsequent renders within the cookie's lifetime see the session; expired session returns null and triggers anonymous render.

- [ ] **3.5 Overlay + meta-token injection**
  - In the production Astro layout (e.g., `packages/web/src/layouts/Base.astro`), read `Astro.locals.editor`.
  - When non-null, inject in `<head>`:
    ```html
    <meta name="ccms:editor-token" content={Astro.locals.editor.apiToken} />
    <meta name="ccms:api-url" content={import.meta.env.PUBLIC_API_URL} />
    <script src={`/_assets/ccms/overlay.${Astro.locals.editor.bundleHash}.js`} defer></script>
    ```
  - Set `<html data-ccms-tenant={tenant.id}>` always (the overlay reads it; harmless when overlay is absent).
  - **Acceptance:** rendered HTML for an editor-session request includes the script + meta tags; anonymous request omits them.

- [ ] **3.6 Mint per-render API JWT**
  - When editor session detected, mint a fresh JWT with the same KMS key as `/editor/site-token`. Claims: `{ sub, tenant, exp: now+10min, type: 'overlay' }`.
  - Pass to layout via `Astro.locals.editor.apiToken`.
  - **Acceptance:** overlay POSTs include the token; editor API validates successfully against the same KMS public key.

- [ ] **3.7 Cache-control branching**
  - When `editorSession != null` OR `isPreview === true`: `Cache-Control: private, no-store`.
  - Otherwise: `Cache-Control: public, max-age=60, stale-if-error=86400`.
  - **Acceptance:** editor renders return `private, no-store`; CloudFront does not cache them (verified via `X-Cache: Miss from cloudfront` on every editor refresh).

- [ ] **3.8 Per-tenant token CSS injection**
  - SSR Lambda calls `compileTokensForTenant(tenant)` once per request.
  - Memoize on `${tenant.id}:${tenant.contentVersion}` in module-level Map.
  - Inject as `<style id="ccms-tokens">{cssString}</style>` in the layout `<head>`.
  - **Acceptance:** changing `tokens.color.accent` in the DDB tenant config changes `--ccms-color-accent` in the rendered CSS within 60s (one cache TTL).

- [ ] **3.9 IAM policy — read-only enforcement**
  - SSR Lambda execution role:
    - `dynamodb:Query`, `dynamodb:GetItem` on the table for content/tenant items
    - `dynamodb:PutItem`, `dynamodb:GetItem` **only** for items with PK starting `SESSION#` or `AUDIT#` (use `dynamodb:LeadingKeys` condition)
    - `s3:GetObject` on assets bucket
    - `kms:GetPublicKey`, `kms:Verify` on the editor-JWT KMS key
    - `kms:Sign` on the editor-JWT KMS key (for minting per-render API JWTs)
  - **No** `dynamodb:UpdateItem`, `dynamodb:DeleteItem`, or `dynamodb:PutItem` on any item with PK `TENANT#*`.
  - **Acceptance:** see §6.3 below for verification.

---

## 4. Hosted SPA shell wiring

- [ ] **4.1 Minimal edit form**
  - Page: `/editor/[tenant]/[slug]` in the SPA.
  - On mount: fetches via `GET /content/:slug` with `Authorization` + `X-CCMS-Tenant`.
  - Generic form rendered from the content type's Zod schema. A simple recursive renderer covering `string`, `number`, `boolean`, `array`, `object` is sufficient for Phase 1; rich field editors come later.
  - Save button → `PUT /content/:slug`.
  - Publish button → `POST /content/:slug/publish`.
  - **Acceptance:** operator edits the seed page's headline in the SPA; new value visible on `acme.com/<slug>` within 60s.

- [ ] **4.2 "Edit on live site" button**
  - On the SPA's per-page editor: button (label: "Edit on live site →").
  - On click: `POST /editor/site-token` with `{ tenant, slug }`, receives `{ token, redirectUrl }`, opens `redirectUrl` via `window.open(redirectUrl, '_blank')`.
  - **Acceptance:** clicking the button opens a new tab on `acme.com/<slug>` with the overlay loaded and active.

---

## 5. Tenant seed data

- [ ] **5.1 Seed the `default` tenant**
  - Script: `packages/infra/scripts/seed-default-tenant.ts`
  - Writes to DDB:
    - `TENANT#default / CONFIG` — tenant config including `tokens` JSON and `domains: ['<your-dev-domain>']`
    - `DOMAIN#<your-dev-domain> / TENANT#default` — GSI1 entry for host→tenant lookup
    - `TENANT#default / PAGE#index` — sample home page with editable headline
    - `TENANT#default / PAGE#about` — sample about page
  - Run via `pnpm --filter infra seed:dev`.
  - **Acceptance:** fetching the dev domain renders the seeded home page with the seeded tokens applied.

---

## 6. Verification gates

All six must pass in CI on a fresh deploy for Phase 1 to be considered complete.

- [ ] **6.1 SPA edit visible on live site**
  - Test: `tests/e2e/spa-edit.spec.ts` (Playwright)
  - Steps: log in to SPA → open `/editor/default/index` → change headline to a unique string → save → wait 65s → fetch `https://<dev-domain>/` from a fresh anonymous browser context → assert new headline visible.

- [ ] **6.2 Inline overlay edit visible on live site**
  - Test: `tests/e2e/inline-edit.spec.ts` (Playwright)
  - Steps: log in to SPA → open `/editor/default/about` → click "Edit on live site" → in new tab, click headline → type unique string → blur → wait 65s → fetch `https://<dev-domain>/about` from fresh anonymous browser context → assert new headline visible.

- [ ] **6.3 SSR Lambda has no content-write IAM**
  - CI step: run `aws iam simulate-principal-policy` (or IAM Access Analyzer) against the SSR Lambda role for actions `dynamodb:UpdateItem`, `dynamodb:DeleteItem`, `dynamodb:PutItem` on resources matching `arn:aws:dynamodb:*:*:table/ccms-prod` with `RequestedContext.dynamodb:LeadingKeys = TENANT#*`.
  - Assertion: all three return `implicitDeny` or `explicitDeny`.
  - Wire as a required CI gate; deploy fails if any return `allowed`.
  - Reference: [§6.3](CCMS-AWS-SPEC.md#63-iam-scoping).

- [ ] **6.4 Token CSS reflects DDB changes**
  - Test: `tests/integration/tokens-runtime.spec.ts`
  - Steps: write a unique color value to `TENANT#default / CONFIG` `tokens.color.accent` → wait 65s → fetch live page → parse CSS → assert `--ccms-color-accent` matches the unique value.

- [ ] **6.5 Editor session expiry UX**
  - Test: `tests/e2e/session-expiry.spec.ts`
  - Steps: log in, open live site with overlay → set test-only override that shortens cookie expiry to 1 minute → wait 70s → click headline, attempt edit → assert overlay status pill shows `expired` and clicking it opens the SPA.

- [ ] **6.6 Provisioned concurrency keeps cold start under target**
  - Test: load test from a clean state — issue 100 concurrent requests to the SSR Lambda → assert p95 < 200ms (with 1 unit of provisioned concurrency, per [§4.2](CCMS-AWS-SPEC.md#42-compute)).

---

## Done definition

Phase 1 is complete when **all six verification gates (§6.1–6.6) pass in CI** on a fresh deploy from `main`. At that point the system can:

- Render a live tenant site driven by DDB content
- Edit content via the hosted SPA, see it live within 60s
- Edit content via the inline overlay on the live site, see it persist
- Compile per-tenant tokens at request time
- Maintain a strict read-only posture on the SSR Lambda

Phase 2 (media pipeline) can then begin.
