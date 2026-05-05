# CCMS on AWS — Architecture & Implementation Specification

**Status:** Draft for development handoff
**Audience:** Engineering team implementing the live hosting layer
**Scope:** Productionizing the existing local-only CCMS monorepo on AWS for boutique multi-tenant hosting
**Version:** 1.0

---

## 1. Executive Summary

CCMS today is a local-only Astro monorepo. To operate as a live multi-tenant CMS, the system needs:

- A persistent content store (currently filesystem-only)
- An authenticated editor experience (currently dev-only inline editor)
- A media pipeline (currently local file references)
- Multi-tenant routing and per-domain TLS (currently single-site dev mode)
- A deployable backend (currently `astro dev` only)

This spec defines a **shared control plane + shared data plane with logical tenant isolation** running on AWS serverless primitives. The architecture optimizes for **boutique scale (5–25 clients, sub-million PV/month aggregate)**, low operator overhead, and predictable cost.

**Key design decisions baked into this spec:**

| Decision | Choice | Rationale |
|---|---|---|
| Tenancy | Hybrid: shared control plane, shared data plane with logical isolation | Matches scale; isolation via DDB partition keys + S3 prefixes |
| Content backend | DynamoDB single-table + on-demand SSR | Edits visible without rebuild |
| Edge | **Single shared CloudFront distribution with SAN cert** (revised from per-tenant) | Eliminates per-tenant propagation, simpler tenant lifecycle |
| SSR runtime | Lambda Function URL + arm64 + 1024 MB | No API Gateway in the SSR path; lower cost, lower latency |
| Editor API | API Gateway HTTP API + Cognito JWT authorizer | Built-in auth integration |
| Editor surface | **Hybrid: hosted SPA at `cms.your-agency.com` for management workflows + inline overlay on tenant sites for in-context edits** | Preserves PRODUCT.md's click-to-edit pitch and the demo-as-conversion mechanic while still covering bulk admin workflows the SPA is better suited for. Auth bridge ferries the Cognito session to the live site (§5.2.3). |
| Cache strategy | Short TTL (60s) + `stale-if-error` + targeted invalidation on publish | Avoids coupling writes to CloudFront control plane |
| IaC | SST v3 (on CDK) | First-class Astro construct; TypeScript matches monorepo |
| CI/CD | GitHub Actions + OIDC | No long-lived AWS keys |

**Estimated steady-state cost:** ~$85–150/month for 25 clients at boutique traffic (excluding domain registration and third-party SaaS). See §11 for the full breakdown.

---

## 2. Architecture Overview

### 2.1 Topology

```
                     Editor (agency operator or client)
                                    │
                                    │  HTTPS (cms.your-agency.com)
                                    ▼
                       ┌─────────────────────────┐
                       │   Editor SPA (S3+CDN)   │
                       └────────────┬────────────┘
                                    │ XHR
                                    ▼
   ┌─────────────────────────────────────────────────────────────┐
   │                  CONTROL PLANE (shared)                     │
   │   ─────────────────────────────────────────────────────     │
   │   Cognito User Pool ──▶ JWT (with tenants[] claim)          │
   │   API Gateway HTTP API (Cognito authorizer)                 │
   │      │                                                      │
   │      ▼                                                      │
   │   API Lambda  ──── reads/writes ──▶  DynamoDB (single table)│
   │      │                                                      │
   │      └── presigned PUT ──▶  S3 (originals)                  │
   │                                  │                          │
   │                                  │ ObjectCreated            │
   │                                  ▼                          │
   │                            Image Lambda (Sharp)             │
   │                                  │                          │
   │                                  ▼                          │
   │                              S3 (derivatives)               │
   └─────────────────────────────────────────────────────────────┘
                                    │
                                    │ DDB writes drive
                                    │ targeted invalidations on publish
                                    ▼
   ┌─────────────────────────────────────────────────────────────┐
   │                    DATA PLANE (shared)                      │
   │   ─────────────────────────────────────────────────────     │
   │              Single CloudFront distribution                 │
   │      (SAN cert covering all tenant apex + www domains)      │
   │                          │                                  │
   │             ┌────────────┼────────────┐                     │
   │             ▼            ▼            ▼                     │
   │        acme.com    bronte.co     studio.io                  │
   │             │            │            │                     │
   │             └────────────┼────────────┘                     │
   │                          ▼                                  │
   │               CloudFront Function                           │
   │             (host → tenant id, cache-key normalize)         │
   │                          │                                  │
   │              ┌───────────┴───────────┐                      │
   │              ▼                       ▼                      │
   │       SSR Lambda (URL)         S3 (assets, prefix /tenants/<id>/)│
   │              │                                              │
   │              └─ reads DDB (tenant resolved from host)       │
   └─────────────────────────────────────────────────────────────┘
```

### 2.2 Why a single shared CloudFront distribution

The original scope specified per-tenant CloudFront distributions. This spec reverses that decision. A single distribution can carry up to 100 alternate domain names with one SAN certificate covering all of them. For 25 clients:

- **Onboarding:** No 10–15 minute CloudFront propagation delay per tenant; only the SAN cert renewal cycle (handled by ACM automatically).
- **Tenant lifecycle:** Adding/removing a tenant is an alternate-domain entry change, not a distribution lifecycle event.
- **Limits:** Stays well under the 200-distribution soft account limit, leaving headroom for environments and edge cases.
- **Cache:** Shared cache footprint; no per-tenant warm-up.

**When to break a tenant out to its own distribution:**
- Client-specific WAF rules
- Geo-restriction requirements
- Distinct cache TTLs or behaviors
- Compliance demanding distribution-level isolation

These are exception-tier decisions, not defaults. The spec assumes shared throughout.

### 2.3 Why Lambda Function URL instead of API Gateway in the SSR path

API Gateway adds ~10–20ms of latency and ~$1/M requests to every page render. For the SSR path specifically (CloudFront → Lambda), Function URLs are:

- Free (no per-request charge)
- Lower latency
- Simpler IAM model (origin access control via OAC)

API Gateway HTTP API remains the right choice for the **editor API** because Cognito JWT authorizer integration is built in.

---

## 3. Tenancy Model

### 3.1 Identifiers and isolation

| Concern | Mechanism |
|---|---|
| Tenant identifier | Stable string (`acme`, `bronte-co`), generated at onboarding, immutable |
| Host → tenant resolution | CloudFront Function passes `Host` header through; SSR Lambda resolves tenant via DDB GSI1 lookup (cached in Lambda memory ~15min) |
| Data isolation | DDB partition key prefix `TENANT#<id>`; S3 object prefix `tenants/<id>/` |
| IAM-level isolation | Lambda execution role allows only `dynamodb:Query` with `LeadingKeys` condition matching `TENANT#${aws:PrincipalTag/tenant}`; **but** SSR Lambda is multi-tenant so this condition is enforced in application code, not IAM |
| Auth scope | Cognito JWT carries `tenants[]` claim listing tenant IDs the user can access |
| Editor → tenant context | Editor SPA sends `X-CCMS-Tenant: <id>` header; API Lambda validates against JWT claim |

### 3.2 What's shared vs per-tenant

| Resource | Shared | Per-tenant | Notes |
|---|:---:|:---:|---|
| Cognito User Pool | ✅ | | Single pool, tenant membership in DDB |
| API Gateway + API Lambda | ✅ | | |
| SSR Lambda | ✅ | | Resolves tenant from `Host` header |
| Image transform Lambda | ✅ | | |
| DynamoDB single table | ✅ | | Logical isolation via PK |
| S3 media bucket | ✅ | | Logical isolation via prefix |
| S3 assets bucket | ✅ | | |
| CloudFront distribution | ✅ | | Single distribution, all tenant domains as SAN |
| ACM certificate | ✅ | | Single cert with SAN entries for all tenants |
| Route 53 hosted zone | | ✅ | If tenant delegates DNS to AWS |
| Tenant config item | | ✅ | One DDB item per tenant |

---

## 4. Resource Inventory

### 4.1 Edge & content delivery

| Resource | Specification |
|---|---|
| **CloudFront distribution** | One. Origins: SSR Lambda Function URL (default behavior), S3 assets bucket (path pattern `/_assets/*`), S3 media bucket (path pattern `/_media/*`). HTTP/2 + HTTP/3. Origin Access Control (OAC) for both S3 origins and the Lambda URL. |
| **ACM certificate** | One in `us-east-1`. SAN entries for each tenant apex + `www`. Renewed automatically. Add tenants via ACM `RequestCertificate` with new SANs (or reuse — see §6.4). |
| **CloudFront Function** | Viewer-request: normalize host (lowercase, strip `www.`), set `x-tenant` header, set cache key headers. Free tier: 2M invocations/month per function; well under threshold. |
| **Lambda@Edge** | Not used. Regional Lambda + CloudFront Function covers all needs. |
| **Cache policy** | TTL: default 60s, max 86400s. Cache key includes: `Host`, `Accept-Encoding`, query string allowlist (`?preview=*` excluded — bypasses cache). Cookies: none. |
| **Origin request policy** | Forwards `Host`, `x-tenant`, `Authorization` (for previews) to origin. |
| **Response headers policy** | Strict-Transport-Security, Content-Security-Policy (per-tenant from config), X-Content-Type-Options, Referrer-Policy. |

### 4.2 Compute

| Resource | Specification |
|---|---|
| **SSR Lambda** | Runtime: `nodejs20.x`. Architecture: `arm64`. Memory: 1024 MB. Timeout: 10s. Function URL with IAM auth (CloudFront OAC). Provisioned concurrency: 1 per region (kills cold-start tail). Adapter: `astro-sst` (the SST v3 Astro component handles bundling and Lambda packaging). The §5.5 handler shape is illustrative; actual Lambda entry comes from `astro-sst`. |
| **API Lambda** | Runtime: `nodejs20.x`. Architecture: `arm64`. Memory: 512 MB. Timeout: 10s. Behind API Gateway HTTP API. Routes: see §6.5. |
| **Image Lambda** | Runtime: `nodejs20.x`. Architecture: `arm64`. Memory: 2048 MB (Sharp is CPU-bound; higher memory = faster + cheaper per invocation). Timeout: 30s. Sharp via Lambda layer (arm64 build). Triggered by S3 ObjectCreated events on the originals prefix. |
| **API Gateway HTTP API** | One. Cognito JWT authorizer on all routes except `OPTIONS` (CORS preflight) and `GET /health`. Throttling: 100 req/sec burst, 50 sustained per route. |

### 4.3 Data

| Resource | Specification |
|---|---|
| **DynamoDB single table** | Name: `ccms-prod`. Billing: on-demand. PITR: enabled. Streams: disabled (audit entries are written explicitly by API Lambda — see §6.3 — so no fan-out subscriber is needed; enable streams later if a use case emerges). Partition key `pk`, sort key `sk`. See §4.5 for entity model. |
| **S3 media bucket** | Name: `ccms-media-prod-<account>`. Versioning: enabled. Lifecycle: noncurrent versions to Glacier after 30 days; delete after 1 year. Encryption: SSE-S3. Public access: blocked (CloudFront via OAC). |
| **S3 assets bucket** | Name: `ccms-assets-prod-<account>`. Versioning: enabled (rollback safety net). Lifecycle: noncurrent versions deleted after 90 days. |
| **S3 editor SPA bucket** | Name: `ccms-editor-prod-<account>`. Hosts the editor app static bundle. |

### 4.4 DynamoDB single-table entity model

| Entity | PK | SK | GSI1PK | GSI1SK | Notes |
|---|---|---|---|---|---|
| Tenant config | `TENANT#<id>` | `CONFIG` | `DOMAIN#<host>` | `TENANT#<id>` | GSI1 enables host → tenant lookup |
| Page content | `TENANT#<id>` | `PAGE#<slug>` | | | Page frontmatter + body |
| Collection item | `TENANT#<id>` | `COLLECTION#<name>#<id>` | `TENANT#<id>#STATUS` | `<status>#<published_at>` | GSI1 enables list-by-status queries |
| User-tenant membership | `USER#<sub>` | `TENANT#<id>` | `TENANT#<id>` | `USER#<sub>` | GSI1 enables list-tenant-users |
| Audit entry | `AUDIT#<tenant>#<yyyy-mm>` | `<timestamp>#<action>#<actor>` | | | TTL: 1 year |
| Media metadata | `TENANT#<id>` | `MEDIA#<sha256>` | | | Original filename, MIME, dimensions, derivative URLs |

One GSI (`GSI1`) covers domain lookup, status filtering, and reverse user-tenant lookup. Resist adding more GSIs without a clear access pattern.

### 4.5 Auth

| Resource | Specification |
|---|---|
| **Cognito User Pool** | One. Sign-in: email. Password policy: 12+ chars, mixed case, number, symbol. MFA: optional (recommend required for operator role). |
| **Cognito hosted UI** | Used for v1. Custom domain `auth.your-agency.com`. |
| **Pre-token-generation Lambda trigger** | Reads user's tenant memberships from DDB, adds `tenants` (JSON-stringified array) and `role` claims to the access token. Timeout budget: 2s (Cognito's hard limit is 5s; cold-start nodejs20.x + DDB query typically lands at 700–1500ms). Alarm on trigger errors >1% over 5 min — sign-in fails closed if this trigger errors. |
| **App client** | Two: editor SPA (PKCE flow, no secret), CLI (client_credentials for ops automation). |
| **Cognito Identity Pool** | Not used. Editor uploads via API-issued presigned PUTs; simpler than direct browser-to-S3 federation at this scale. |

---

## 5. Implementation Patterns

### 5.1 Cache invalidation flow

**Strategy:** Short TTL with `stale-while-revalidate`, targeted invalidation only on explicit publish.

**Default response headers from SSR Lambda:**

```
Cache-Control: public, max-age=60, stale-if-error=86400
ETag: "<sha256-of-rendered-html>"
```

CloudFront caches for 60s; after expiry the next request revalidates against the origin synchronously. On origin failure CloudFront serves the stale cached copy (`stale-if-error`). Edits propagate within ~60s without any control-plane API call.

> **Note on `stale-while-revalidate`:** earlier drafts of this spec included `stale-while-revalidate=86400` in the header. CloudFront does **not** implement RFC 5861 SWR background revalidation — that directive is honored by browsers, not by the CDN. Including it is not harmful (browsers still benefit) but should not be framed as CDN behavior. Omitted here to avoid the ambiguity.

**Editor preview path:** Editor SPA sends `?preview=<jwt>` on preview renders. SSR Lambda detects, validates JWT, returns `Cache-Control: private, no-store`. CloudFront passes through (preview query param is not in cache key allowlist).

**Explicit publish:** When editor clicks Publish (vs autosave), API Lambda issues `CreateInvalidation` for the affected paths only:
- Page edit → `/<slug>` and `/`
- Collection item → `/<collection>/<slug>` and `/<collection>`

CloudFront invalidations: first 1000/month free, $0.005/path after. At boutique scale this stays in free tier indefinitely.

**Cross-page reference invalidation (e.g., homepage lists posts):** Do not maintain a dependency graph. Two acceptable patterns:
1. Accept 60s lag for index pages (simplest; matches user expectations for "saved" vs "live").
2. Per-tenant content version: increment `content_version` in tenant config on every publish; include in cache key via response `Vary: x-content-version` set by CloudFront Function. Bumping the version invalidates the entire tenant cache atomically.

**Use pattern 1 by default. Reserve pattern 2 for "republish all" operator action.**

### 5.2 Editor surface (hybrid: hosted SPA + inline overlay)

CCMS ships **two editor surfaces** that share one Cognito identity, one DDB write path, and one audit trail. The split reflects the two genuinely distinct jobs operators have:

| Surface | Address | Job |
|---|---|---|
| **Hosted SPA** | `cms.your-agency.com` | Management workflows: page lists, content tree navigation, media library, scheduling, drafts, role/user admin, audit log review, new-page creation, bulk operations |
| **Inline overlay** | Each tenant site (e.g., `acme.com`) | In-context content edits: click headline → contentEditable → save. Reuses the existing dev overlay client unchanged. |

The inline overlay is also the product's conversion mechanic per [PRODUCT.md](./PRODUCT.md) and [briefs/editor-as-demo.md](./briefs/editor-as-demo.md): a public visitor on the demo site sees the same interaction the customer's operators see — just backed by `localStorageSource` instead of DDB.

#### 5.2.1 Hosted SPA

**Domain:** `cms.your-agency.com`. Single domain for all tenants. Tenant context resolved from the JWT `tenants` claim post-login.

**Stack:**
- S3 bucket for static SPA bundle
- CloudFront distribution (separate from the tenant data-plane distribution; different cache rules, different origin)
- Route 53 record pointing to the editor distribution
- ACM cert for `cms.your-agency.com` and `auth.your-agency.com`

**Runtime config:** Editor bundle does NOT bake env values. On boot, fetches `/config.json` from same S3 bucket:
```json
{
  "apiUrl": "https://api.your-agency.com",
  "cognitoDomain": "auth.your-agency.com",
  "cognitoClientId": "...",
  "region": "us-west-2"
}
```
Lets dev/staging/prod share a single bundle. Redeploys for env changes don't require rebuild.

**Tenant picker flow:**
1. User logs in via Cognito hosted UI (PKCE)
2. Editor SPA receives access token, decodes `tenants` claim
3. If `tenants.length === 1`: auto-select, store in localStorage, route to editor
4. If `tenants.length > 1`: render tenant picker, store selection
5. Every API call includes `Authorization: Bearer <token>` and `X-CCMS-Tenant: <id>`
6. API Lambda validates `X-CCMS-Tenant` is in JWT's `tenants` claim before reading DDB

**JWT is the source of truth for tenant access.** The header is a UX convenience, not an authorization signal.

#### 5.2.2 Inline overlay on tenant sites

**Reuse:** the production inline overlay is the existing [packages/overlay/src/client.ts](packages/overlay/src/client.ts) — same DOM scan for `data-ccms-id="<collection>:<id>:<field>"`, same `enterEdit` / blur-saves / Esc-reverts mechanics, same status pill. The only production changes are:

1. **Source swap.** Dev uses `collectionsSource` (filesystem). Production uses a thin `apiSource` that POSTs to the editor API at `api.your-agency.com`. Both implement the existing `ContentSource` interface from [packages/core/src/content-source.ts](packages/core/src/content-source.ts) — no client logic changes, just a constructor argument.
2. **Auth header on writes.** The overlay reads a short-lived JWT from a `<meta name="ccms:editor-token">` tag injected into the page by SSR (see auth bridge below) and includes `Authorization: Bearer <token>` on each save.
3. **CORS preflight.** One preflight per session; `Access-Control-Max-Age: 86400` keeps it cached. Negligible.

**Distribution:** The overlay client bundle is built by the `packages/overlay` package and deployed to the assets bucket as `/_assets/ccms/overlay.<hash>.js`. SSR Lambda injects `<script src="/_assets/ccms/overlay.<hash>.js" defer>` only when the editor session cookie is valid.

**Public demo variant** ([briefs/editor-as-demo.md](./briefs/editor-as-demo.md)): same overlay bundle, constructed with `localStorageSource` instead of `apiSource`, no auth, no DDB writes. This is the conversion mechanic and proves the overlay is genuinely source-agnostic.

#### 5.2.3 Auth bridge — SPA session → live-site overlay

Tenant domains (`acme.com`) and the agency domain (`*.your-agency.com`) have different apex roots, so a single shared cookie is not possible. The bridge ferries the operator's Cognito identity into a tenant-scoped editor session via a short-lived signed token.

```
Operator in SPA at cms.your-agency.com
  │
  │ Clicks "Edit on live site" next to a page
  ▼
SPA → POST api.your-agency.com/editor/site-token
       { tenant: "acme", slug: "/about" }
  │
  │ Editor API issues a 5-min site-edit JWT
  │ bound to (sub, tenant, slug, exp)
  ▼
SPA opens new tab: acme.com/about?ccms-editor=<jwt>
  │
  ▼
SSR Lambda
  │ - Validates JWT signature (Cognito JWKS) and binding
  │ - Sets HttpOnly cookie ccms-editor (Secure, SameSite=Lax,
  │   scoped to acme.com, 1h TTL) holding a server-side session ID
  │ - 302s to /about (clean URL — JWT no longer in address bar)
  ▼
Subsequent requests on acme.com
  │ - SSR Lambda sees cookie, injects overlay script
  │ - SSR Lambda also embeds a fresh 10-min API JWT in
  │   <meta name="ccms:editor-token"> for the overlay
  │   to use as Authorization on writes
  ▼
Overlay edit → POST api.your-agency.com/content/:slug
  Authorization: Bearer <api-jwt>
  X-CCMS-Tenant: acme
```

**Security properties:**
- Cookie is HttpOnly + tenant-scoped: not readable by tenant page JS, not usable on other tenants' domains.
- API JWT in meta tag is short-lived (10 min, refreshed on every page render).
- All writes still go through the editor API Lambda — **SSR Lambda stays read-only** (no DDB write IAM grants).
- Same audit trail as SPA writes: every save records the operator's `sub` + tenant ID.

**Session expiry UX:** When the cookie expires, the overlay receives a 401 from the next save attempt. The overlay status pill flips to `expired`; clicking it opens cms.your-agency.com to renew. This avoids forcing logout on the live page mid-edit.

### 5.3 Tenant lifecycle

#### Onboarding

Single command: `ccms tenant create acme --domain acme.com [--www]`.

The CLI **does not call AWS APIs directly.** It appends the tenant entry to `packages/infra/src/tenants.json`, commits, and opens a PR (per §7.2). On merge, GitHub Actions runs `sst deploy --stage prod`, which is where the side effects below happen — IaC reconciliation drives ACM SAN updates, CloudFront alternate-domain changes, and Route 53 records. A `tenant-bootstrap` Lambda invoked at the tail of the deploy completes the imperative steps that don't fit cleanly into IaC (Cognito invites, content seeding, status flip), idempotently:

1. Validate inputs (domain not already registered, tenant ID unique)
2. Write `TENANT#acme / CONFIG` item to DDB (status: `PROVISIONING`)
3. Add SANs to ACM certificate (`acme.com`, `www.acme.com`) — triggers DNS validation
4. Wait for cert validation (poll, ~2–5 min if Route 53 hosted; manual confirmation step if client owns DNS)
5. Add alternate domain names to CloudFront distribution
6. If client delegates DNS: create Route 53 records (alias to CloudFront)
7. If client owns DNS: emit instructions for client to CNAME to CloudFront distribution domain
8. Seed default content (copy from registry defaults to DDB)
9. Invite editor users via Cognito `AdminCreateUser`
10. Update tenant status to `ACTIVE`
11. Write audit log entry

**Idempotency:** Each step checks current state before acting. Re-running the command after partial failure is safe.

**Error handling:** On any failure, tenant remains in `PROVISIONING` status. Operator inspects logs, fixes underlying issue, re-runs command. No automatic rollback.

#### Deletion

Single command: `ccms tenant delete acme --confirm-domain acme.com`.

Under the hood, a `tenant-delete` Lambda performs sequentially. Operator CLI polls and reports progress:

```
[1/9] Mark tenant DELETING in DynamoDB ✓
[2/9] Remove alternate domain from CloudFront distribution
      ▓▓▓▓▓▓▓▓▓▓░░░░░░░░░░ waiting for Deployed (typically 10–15 min)
[3/9] Remove SAN entries from ACM certificate
[4/9] Delete Route 53 records (if AWS-managed)
[5/9] Query and batch-delete DDB items with PK = TENANT#acme
[6/9] List and delete all S3 objects under tenants/acme/ (including all versions and delete markers)
[7/9] Disable Cognito users whose only tenant membership was acme
[8/9] Hard-delete TENANT#acme / CONFIG from DDB
[9/9] Write final audit log entry
```

**Critical implementation notes:**

- **CloudFront SAN removal:** Distribution must be in `Deployed` state before next operation. The Lambda submits the change and returns a token; the CLI polls.
- **ACM SAN reduction:** ACM does not support reducing SANs. The actual flow is: request a new cert with reduced SANs, validate, attach to distribution, delete the old cert. This must complete during the propagation wait of step 2.
- **S3 versioning trap:** A naive `aws s3 rm --recursive` leaves all noncurrent versions and delete markers behind. Implementation must use `list-object-versions` and explicitly delete every version ID + every delete marker. **This is the most common bug in tenant-deletion code.**
- **Cognito multi-tenant users:** The agency operator account typically belongs to all tenants. Only disable users whose membership count equals 1 and the membership is the tenant being deleted.
- **Resumability:** Every step must be idempotent. CLI accepts `--from-step N` to resume from a specific step after manual intervention.

**Verification sweep:** After step 9, the script lists all AWS resources tagged `tenant=acme` (Resource Groups Tagging API) and confirms zero matches. Tag every per-tenant resource at creation for this purpose.

### 5.4 Media pipeline

```
Editor browser
    │ POST /media/upload  (file metadata only)
    ▼
API Lambda
    │ generates presigned PUT URL with content-type, max size constraints
    │ writes media metadata stub to DDB (status: UPLOADING)
    ▼
Editor browser ── PUT (binary) ──▶ S3 originals bucket (tenants/<id>/originals/<sha>)
                                          │ ObjectCreated:Put
                                          ▼
                                    Image Lambda (Sharp)
                                          │ generates avif, webp, jpeg
                                          │ at 4 widths: 480, 960, 1440, 2880
                                          ▼
                                    S3 (tenants/<id>/derivatives/<sha>/<width>.<format>)
                                          │
                                          ▼
                                    DDB: update media item status: READY
                                          │
                                          ▼
                              Editor SPA polls GET /media/:sha
```

**Why batch derivative generation upfront vs on-demand:**
- Predictable cost (one transform per upload, not per viewer)
- Cache-Control headers can be `immutable` since derivatives never change
- CloudFront caches derivatives indefinitely

**On-demand mode** (revisit if upload volume becomes seasonal/spiky): replace upfront generation with a `/_img/<sha>?w=960&fmt=avif` route that lazily generates and caches.

**Sharp performance:** arm64 + 2048 MB Lambda + Sharp 0.33+ gives ~400–700ms for a 4000×3000 source generating 4 widths × 3 formats. Cost per upload: ≈$0.0001 (2048 MB × 0.6s arm64 Lambda + 12 S3 PUTs). Even with 10× headroom for huge originals you stay under $0.001.

**Editor notification (upload completion):** Editor SPA polls `GET /media/:sha` every 1.5s for up to ~15s after the PUT completes; transitions from `UPLOADING` → `READY` when derivatives land. WebSocket via API Gateway WS API was considered and rejected — it adds $1/M messages + $0.25/M connection-minutes plus a stateful WS layer, contradicting the spec's "no API Gateway in the hot path" thesis. Polling at 25-tenant scale is free and trivial.

### 5.5 SSR Lambda implementation pattern

The §4.2 row commits to `astro-sst` for production packaging. The handler shape below is illustrative — it shows the request-scoped logic the Lambda needs to perform on top of whatever entry `astro-sst` generates.

```typescript
// Conceptual shape of per-request logic, layered onto the astro-sst entry.
import { app } from "astro-sst/server"; // generated by astro-sst build
import { getTenantByHost } from "./tenant-resolver";
import { dynamoSource } from "./content-source-ddb";
import { handleEditorBridge, readEditorSession, mintApiToken } from "./editor-session";

export const handler = async (event) => {
  const host = event.headers.host?.toLowerCase().replace(/^www\./, "");
  const tenant = await getTenantByHost(host); // cached in Lambda memory + DDB GSI1
  if (!tenant) return { statusCode: 404, body: "Not found" };

  // Auth bridge: if ?ccms-editor=<jwt> is present, validate, set cookie, redirect to clean URL
  const bridgeResponse = await handleEditorBridge(event, tenant);
  if (bridgeResponse) return bridgeResponse;

  // Editor session: if HttpOnly cookie present and valid, page renders with overlay injected
  const editorSession = readEditorSession(event, tenant);

  // Preview mode (separate path used by the SPA's preview iframe)
  const previewToken = new URL(event.rawPath, `https://${host}`).searchParams.get("preview");
  const isPreview = previewToken ? await validatePreviewToken(previewToken, tenant.id) : false;

  // Inject tenant-scoped read-only content source into Astro.
  // SSR Lambda is read-only; writes go through the editor API (see §5.2.3).
  const html = await app.render({
    request: event,
    locals: {
      tenant,
      content: dynamoSource(tenant.id, { includeDrafts: isPreview || !!editorSession }),
      editor: editorSession
        ? { sub: editorSession.sub, apiToken: mintApiToken(editorSession, tenant) }
        : null,
    },
  });

  // When editor session is active, inject overlay script + meta token tag.
  // This is done in an Astro layout via `Astro.locals.editor`, not here, but the
  // Lambda's job is to surface the session in locals for the layout to read.

  const cacheable = !isPreview && !editorSession;
  return {
    statusCode: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": cacheable
        ? "public, max-age=60, stale-if-error=86400"
        : "private, no-store",
      "etag": `"${sha256(html)}"`,
    },
    body: html,
  };
};
```

**Tenant cache:** `getTenantByHost` caches in Lambda memory for the container lifetime (~15 min idle). Cache miss → DDB GSI1 query (sub-10ms). Tenant config changes are rare; eventual consistency at 15min is acceptable.

**Content source:** The `dynamoSource` adapter implements the same (extended-with-`create`/`delete`) `ContentSource` interface as the existing `collectionsSource` (per [packages/core/src/content-source.ts](packages/core/src/content-source.ts)). SSR Lambda uses the read-only constructor; editor API Lambda uses the read/write constructor. **SSR Lambda does not have DDB write IAM** — the inline overlay's writes are POSTed to the editor API, not handled here.

---

## 6. Auth & Tenant Isolation

### 6.1 Identity flow

**SPA login (cms.your-agency.com):**
1. Editor navigates to `cms.your-agency.com`
2. Editor SPA detects no valid token, redirects to Cognito hosted UI at `auth.your-agency.com`
3. User authenticates (email + password, optionally MFA)
4. Cognito **pre-token-generation Lambda trigger** fires; reads `USER#<sub>` items from DDB to enumerate tenant memberships
5. Trigger adds claims: `tenants: ["acme", "bronte-co"]`, `role: "editor"` (or `operator`)
6. Cognito returns access token + ID token to editor SPA via OAuth PKCE redirect
7. Editor SPA stores tokens, displays tenant picker if `tenants.length > 1`

**Inline overlay bridge (acme.com):**
8. From the SPA, operator clicks "Edit on live site" → SPA calls editor API `POST /editor/site-token` with `{ tenant, slug }`, gets back a 5-min site-edit JWT bound to `(sub, tenant, slug, exp)`
9. SPA opens new tab to `acme.com/<slug>?ccms-editor=<jwt>`
10. SSR Lambda validates the JWT against Cognito JWKS, sets HttpOnly `ccms-editor` cookie scoped to `acme.com` (1h TTL, holding a server-side session ID), 302s to clean URL
11. On every subsequent render, SSR Lambda mints a fresh 10-min API JWT (from the session) and embeds it in `<meta name="ccms:editor-token">` for the overlay to use as `Authorization` on writes to the editor API

See §5.2.3 for the full bridge sequence and security properties.

### 6.2 API authorization

API Gateway HTTP API has Cognito JWT authorizer attached to all routes. The authorizer validates token signature, expiration, and audience. Route handlers receive the JWT claims in `event.requestContext.authorizer.jwt.claims`.

**Application-level check (every API Lambda handler):**
```typescript
const tenantId = event.headers["x-ccms-tenant"];
const allowedTenants = JSON.parse(claims.tenants); // ["acme", "bronte-co"]
if (!allowedTenants.includes(tenantId)) {
  return { statusCode: 403, body: JSON.stringify({ error: "tenant_forbidden" }) };
}
```

**This check must happen before any DDB query.** Code review checklist item.

### 6.3 IAM scoping

**Editor API Lambda execution role** (handles all writes — SPA writes and inline-overlay writes):
- `dynamodb:Query`, `PutItem`, `UpdateItem`, `DeleteItem` on the single table — **without** `LeadingKeys` condition (Lambda is multi-tenant)
- `s3:PutObject`, `s3:GetObject` on media bucket — **without** prefix condition (same reason)
- `cloudfront:CreateInvalidation` on the data-plane distribution

**SSR Lambda execution role** (read-only — explicitly):
- `dynamodb:Query`, `dynamodb:GetItem` on the single table
- `s3:GetObject` on the assets bucket (for static resources)
- **No** DDB write actions. **No** S3 write actions. **No** CloudFront actions.
- Verified in CI by an IAM access analyzer / policy lint that fails the build if any write action appears in the SSR role.

Inline overlay writes are POSTed to the editor API (§5.2.2 / §5.2.3), so SSR Lambda's read-only posture holds regardless of editor session state. This keeps the blast radius of any SSR-render-time vulnerability strictly to data exfiltration of already-public content.

Tenant isolation in the editor API Lambda is enforced **only** in application code. This is a deliberate trade-off: the alternative (per-tenant Lambda execution roles) doesn't scale to runtime tenant resolution. Compensating controls:
- All DDB queries go through a single `withTenant(tenantId, fn)` wrapper that prepends `TENANT#${tenantId}` to all PK arguments
- Lint rule rejects raw `dynamodb.query()` calls outside the wrapper
- Audit log entry on every write

### 6.4 ACM SAN management

Single cert with all tenant domains as SANs. Operationally:

- ACM allows up to 100 SANs per certificate. Boutique scale (50 domains for 25 tenants × {apex, www}) fits comfortably.
- Adding a tenant: ACM does not support adding SANs in-place. The tenant-create Lambda **issues a new cert** with all existing SANs + new SANs, validates, attaches to the CloudFront distribution, then deletes the old cert.
- This adds 2–5 minutes to onboarding (DNS validation) but happens once per tenant.

**At ~75 tenants, plan to shard into multiple distributions** (one per ~50 tenants) to stay under the SAN limit and keep cert rotation tractable.

---

## 7. Infrastructure as Code

### 7.1 SST v3 (on CDK)

Choice rationale:
- First-class Astro deployment construct
- TypeScript matches monorepo
- Component model maps cleanly to per-tenant patterns
- Native CDK escape hatch for anything SST doesn't model

Repo layout:
```
packages/
  infra/
    sst.config.ts
    src/
      shared.ts          # control + data plane shared resources
      tenants.ts         # imports tenants.json, instantiates per-tenant resources
      tenants.json       # source of truth for tenant manifest
      components/
        Tenant.ts        # custom component: ACM SAN + DNS records
```

### 7.2 Tenant manifest as IaC source of truth

```json
// tenants.json
{
  "tenants": [
    {
      "id": "acme",
      "domains": ["acme.com", "www.acme.com"],
      "dnsManagement": "aws",
      "createdAt": "2026-05-01"
    },
    {
      "id": "bronte-co",
      "domains": ["bronte.co"],
      "dnsManagement": "client",
      "createdAt": "2026-05-15"
    }
  ]
}
```

`ccms tenant create` appends to this file, commits, opens a PR. CI deploys on merge. This gives:
- Git history of every tenant change
- PR review enforcement
- Trivial rollback (`git revert` + re-deploy)

**Pattern B alternative** (runtime tenant creation via Lambda calling AWS APIs directly without IaC) is rejected at this scale. The 5–8 min IaC deploy is a feature: it forces tenant changes through PR review and prevents drift.

### 7.3 Cross-region complications

ACM certs for CloudFront must live in `us-east-1` regardless of where the rest of the stack lives. The `Tenant` component uses an explicit `us-east-1` provider for ACM resources; rest of the stack uses the primary region (recommend `us-west-2` or `eu-west-1` based on operator location).

```typescript
// packages/infra/src/components/Tenant.ts
const usEast1 = new aws.Provider("us-east-1", { region: "us-east-1" });

// ACM cert in us-east-1
const cert = new aws.acm.Certificate("primary-cert", { ... }, { provider: usEast1 });

// CloudFront is global but managed from any region
const dist = new aws.cloudfront.Distribution("data-plane", { ... });
```

---

## 8. CI/CD

### 8.1 Pipeline

GitHub Actions on push to `main`:

```yaml
jobs:
  lint:                 # eslint, tsc --noEmit, prettier check
  test:                 # vitest unit + integration
  build-registry:       # bundle elements from packages/cli/registry/
  build-web:            # astro build with node adapter
  build-editor:         # vite build for editor SPA
  deploy-staging:       # sst deploy --stage staging
  smoke-test-staging:   # automated checks against staging
  deploy-prod:          # sst deploy --stage prod (manual approval gate)
```

### 8.2 OIDC role

GitHub OIDC trust policy on dedicated `github-actions-deployer` IAM role. No long-lived AWS keys in repo or in GitHub secrets. Role permissions scoped to:
- `cloudformation:*` on stacks matching `ccms-*`
- IAM PassRole to Lambda execution roles
- S3 write to the deployment artifact bucket
- Read access to Parameter Store under `/ccms/`

### 8.3 Environments

> ⚠️ **Free Tier foot-gun (read first if using new AWS accounts):** Post-July 2025 accounts that join an AWS Organization lose Free Tier credits immediately and bump to paid. To preserve the $200 onboarding credits during initial dev, create the dev account **standalone first**, burn the build-phase costs against the credits, and only move it under the Organization once past the build phase. Order matters.

| Stage | AWS Account | Purpose |
|---|---|---|
| `dev` | dev account | Local feature branches deploy here on demand (`sst dev`) |
| `staging` | dev account | Auto-deploys on merge to `main`; smoke-tested |
| `prod` | prod account | Auto-deploys on green staging + manual approval |

AWS Organizations with separate prod and dev accounts provides blast-radius isolation, separate billing visibility, and clean IAM. Cost: $0 (Organizations is free).

---

## 9. Observability

| Layer | Tool | Configuration |
|---|---|---|
| Logs | CloudWatch Logs | 30-day retention on all Lambda log groups (cap cost). JSON-structured logs. |
| Metrics | CloudWatch Metrics | Default Lambda + API Gateway + CloudFront + DDB metrics. |
| Custom metrics | EMF (Embedded Metric Format) | Emit from Lambda logs: `tenant_id`, `render_duration_ms`, `cache_hit`, `ddb_item_count`. |
| Alarms | CloudWatch Alarms → SNS → email + Slack webhook | See §9.1 |
| Distributed tracing | AWS X-Ray | Enabled on SSR Lambda only initially; expand if needed. |
| Frontend errors + RUM | Sentry | Editor SPA + tenant sites. Covers issue grouping, performance monitoring, and Core Web Vitals in one tool. CloudWatch RUM was considered and rejected — it lacks issue grouping, and running both is double-paying for overlapping coverage. Sentry's $26/month is justified at this scale. |

### 9.1 Alarm catalog

| Alarm | Threshold | Action |
|---|---|---|
| API Lambda 5xx rate | >1% over 5min | Slack high-priority |
| SSR Lambda 5xx rate | >0.5% over 5min | Slack high-priority |
| SSR Lambda p99 duration | >2000ms over 15min | Slack normal |
| DDB throttles | any | Slack normal (should never fire on on-demand) |
| CloudFront 5xx rate | >1% over 10min | Slack high-priority |
| ACM cert expiry | <30 days | Email |
| Monthly spend | >$200 | Email (AWS Budgets) |
| Cognito sign-in failures | >50/hour | Slack normal (potential brute force) |

---

## 10. Security

### 10.1 Network

All compute is Lambda; no VPC required for v1 (DDB and S3 access via service endpoints; no RDS, no internal services). Future RDS or ElastiCache would require VPC + NAT Gateway, which adds ~$33/month — defer.

### 10.2 WAF

AWS WAF on the editor API at minimum:
- AWS Managed Rules: Core rule set, Known Bad Inputs, IP reputation list
- Rate limit: 2000 requests per 5 min per IP
- Custom rule: block requests without `Origin` matching editor domain

Cost: ~$10–15/month. Worth it; the editor API has write access.

WAF on tenant data-plane distribution: optional. Adds ~$10/month per distribution. Recommend enabling once any tenant ships interactive features (forms, comments, search).

### 10.3 Secrets

| Secret type | Storage |
|---|---|
| AWS service credentials | None (IAM roles only) |
| Cognito client secrets | None (PKCE flow, no secret) |
| Third-party API keys (Sentry, etc.) | Parameter Store SecureString under `/ccms/<env>/` |
| Database connection strings | N/A (DDB uses IAM) |
| Per-tenant integration keys | DDB tenant config item, encrypted with KMS-CMK |

Parameter Store covers all current needs. Secrets Manager only if rotation becomes a requirement.

### 10.4 Backup & DR

| Asset | Backup strategy |
|---|---|
| DynamoDB | PITR enabled (35-day continuous backup window). Daily on-demand backups retained 90 days. |
| S3 media bucket | Versioning enabled. Cross-region replication: defer (cost vs benefit at boutique scale). |
| S3 assets bucket | Versioning enabled; rebuild from CI is the primary recovery path. |
| Cognito user pool | Periodic export script writes user list to S3 (Cognito has no native backup). |
| Tenant manifest | Git history. |

**RPO target:** 1 hour for DDB content (PITR can replay to any second). **RTO target:** 4 hours for full region failover (manual; not automated at this scale).

---

## 11. Cost Model

Boutique target: 25 clients, sub-million PV/month aggregate.

| Bucket | Estimate / month | Notes |
|---|---|---|
| CloudFront — tenant data plane (1 distribution, ~500 GB egress, 5M requests) | $42–60 | Egress dominates; first 10 TB at $0.085/GB |
| CloudFront — editor SPA (1 distribution, low traffic) | $0–2 | Separate distribution at `cms.your-agency.com` (per §5.2). Negligible egress. |
| Route 53 (avg ~15 zones; some clients keep DNS elsewhere) | $7–10 | $0.50/zone/month + queries |
| Lambda — invocations only (SSR + API + image, <5M, arm64) | $5–10 | |
| Lambda — provisioned concurrency (1 unit on SSR Lambda, single region) | $8–9 | $8.50/mo per 1024 MB arm64 unit. Multiply by region count if you go multi-region. |
| DynamoDB (on-demand, low write rate, PITR enabled) | $2–8 | PITR: ~$0.20/GB/month |
| S3 (storage + requests, ~50 GB) | $2–10 | Standard storage + GET/PUT charges |
| Cognito (well under 50K MAU free tier) | $0 | |
| API Gateway HTTP API (<5M requests) | $1–5 | $1.00/M for first 300M |
| CloudWatch (logs, metrics, alarms) | $5–15 | Logs ingestion is biggest line; 30-day retention helps |
| ACM | $0 | |
| SES (transactional, low volume) | $0–2 | First 62K emails/month free if from Lambda |
| WAF (1 ACL on editor API) | $10–15 | |
| **Total** | **~$85–150/month for 25 clients** | |

Excludes: domain registration ($10–15/yr per domain), Sentry ($26/month for team plan), GitHub Actions minutes (free tier covers boutique).

**Cost surprises to monitor:**

- NAT Gateway: not used in this architecture. If anyone proposes adding one, push back.
- Unattached Elastic IPs: not used.
- CloudWatch Logs ingestion: cap retention at 30 days; use sampling for high-volume debug logs.
- Data transfer: S3 → CloudFront is free. CloudFront → end user is the metered egress. Lambda → DDB within region is free.
- Provisioned concurrency: ~$10/month per warm instance. Worth it for SSR; not needed for API or image Lambdas.

---

## 12. Phased Implementation Plan

### Phase 0: Foundation (Week 1–2)
- AWS Organizations setup (dev + prod accounts) — **note Free Tier ordering in §8.3**
- IAM roles, OIDC for GitHub Actions
- SST repo skeleton in `packages/infra/`
- One DDB single table, one S3 bucket, one Cognito pool — all empty
- Editor SPA shell deployed at `cms.your-agency.com` (login → empty dashboard)
- **Extend `ContentSource` interface** in `packages/core/src/content-source.ts` with `create<T>(collection, id, data)` and `delete(collection, id)`. The current interface only has `get`/`list`/`update`; production write paths (§Appendix A `PUT /content/:slug` upsert) and tenant-deletion bulk delete both need these. Add corresponding methods to `collectionsSource` (`packages/core/src/sources/collections.ts`) so the local dev path stays in sync.

**Acceptance:** Operator can log in to the editor SPA via Cognito. `ContentSource` interface includes `create`/`delete`; `collectionsSource` passes existing tests plus new `create`/`delete` coverage.

### Phase 1: Single tenant, hardcoded (Week 3–4)
- SSR Lambda + Function URL + shared CloudFront (read-only — no DDB write IAM)
- DynamoDB content source adapter (`dynamoSource` implementing `ContentSource`)
- **Write the multi-tenant schema (`TENANT#<id>` PK) and `withTenant(tenantId, fn)` wrapper from day 1.** Hardcode `tenantId = 'default'` until Phase 3 wires Cognito tenant claims. This avoids a schema migration when multi-tenancy lights up — Phase 3 becomes a feature add, not a data-model change.
- **Runtime token compilation in SSR Lambda.** The current `ccmsTokens` integration in `packages/tokens/` runs at Astro build time and emits a static `.ccms/tokens.css`. For multi-tenant SSR, extract `tokensToCss` (already exported from `packages/tokens`) into a per-request compile path. Cache compiled CSS per tenant in Lambda memory keyed by `(tenantId, contentVersion)` from the tenant config.
- Editor API Lambda routes (per Appendix A.1): `GET /content`, `PUT /content`, `POST /publish`, `POST /editor/site-token`
- **Inline overlay production wiring (per §5.2.2 + §5.2.3):**
  - Build [packages/overlay/src/client.ts](packages/overlay/src/client.ts) for production distribution; serve from `/_assets/ccms/overlay.<hash>.js`
  - Add `apiSource` adapter implementing `ContentSource` (POSTs to editor API with `Authorization` from `<meta name="ccms:editor-token">`)
  - SSR Lambda: auth bridge (validate `?ccms-editor=<jwt>`, set cookie, 302), cookie session detection, overlay/meta-token injection when session is active, no-cache headers when overlay is present
  - Editor API: `POST /editor/site-token` route minting site-edit JWTs
- Hosted SPA shell: per-page "Edit on live site" button that calls `POST /editor/site-token` and opens `acme.com/<slug>?ccms-editor=<jwt>`

**Acceptance:**
- Editing content in the SPA appears on the tenant site within one cache TTL.
- Operator clicks "Edit on live site" in the SPA, lands on `acme.com/<slug>` with overlay active, edits a headline inline, sees the change persist on refresh and on a fresh anonymous browser within 60s.
- SSR Lambda IAM has no DDB write actions (verified by IAM access analyzer).
- Token CSS is correctly emitted per request from the DDB tenant config (verified by changing a token value in DDB and confirming the rendered CSS reflects it after cache TTL).

### Phase 2: Media pipeline (Week 5)
- S3 buckets, presigned PUT flow, image Lambda with Sharp
- Editor SPA: upload UI, derivative preview
- CDN serving derivatives with proper Cache-Control

**Acceptance:** Image upload completes in <5s; derivatives served from CDN; editor sees preview within 2s of upload completion.

### Phase 3: Multi-tenancy (Week 6–7)
- Pre-token-generation trigger, tenant claims in JWT
- Tenant picker in editor SPA
- API Lambda tenant validation
- `withTenant` wrapper for all DDB access
- IAM/lint guardrails

**Acceptance:** Two test tenants with disjoint user sets cannot read each other's content via any API path or any Cognito user account.

### Phase 4: Tenant lifecycle (Week 8)
- `ccms tenant create` CLI + Lambda
- `ccms tenant delete` CLI + Lambda (with the S3-versioning correctness)
- ACM SAN management (request new cert, validate, swap, delete old)
- CloudFront alternate domain management
- Idempotency tests

**Acceptance:** Full create → edit → delete cycle for a test tenant leaves zero residual AWS resources tagged with the tenant ID.

### Phase 5: Observability + hardening (Week 9–10)
- Alarms, dashboards, RUM (if applicable), Sentry
- WAF on editor API
- PITR + scheduled DDB backups
- Runbooks: deploy, rollback, tenant create/delete, incident response
- Load test: 1000 concurrent SSR requests across 5 tenants

**Acceptance:** All §9.1 alarms validated by induced failures; load test sustains <500ms p95 SSR latency.

### Phase 6: Production cutover (Week 11–12)
- Migrate first real client from current hosting
- Validate analytics, SEO continuity (301s if URLs change)
- 30-day burn-in before onboarding tenant 2

---

## 13. Open Decisions

These do not change the topology but determine what gets built first. Resolve before starting Phase 1.

0. ~~**Editor model: inline overlay vs hosted SPA vs both.**~~ **RESOLVED 2026-05-04: option (c) — both surfaces.** Hosted SPA at `cms.your-agency.com` for management workflows (lists, scheduling, media library, users, audit, bulk operations); inline overlay on tenant sites for in-context content edits. The inline overlay is also the public conversion mechanic per [briefs/editor-as-demo.md](./briefs/editor-as-demo.md). See §5.2 for the surface split, §5.2.3 for the auth bridge that ferries the operator's Cognito session to the live site, and §6.1 for the identity flow.

1. **Drafts vs live.** `PRODUCT.md` leans live-on-save. Recommended: support a `draft: true` flag per content item. Editor SPA UI can save as draft (private preview) or publish (live with cache invalidation). No architectural impact; ~3 days of editor SPA work.

2. **Public vs private site visibility.** Are tenant sites public, or does any client need login-gated content? If gated, requires viewer auth flow at the CloudFront layer (CloudFront Function + signed cookies). Defer unless a Phase 1 client requires it.

3. **Image originals retention.** Forever, or 90-day → Glacier? Recommend: keep originals forever in Standard-IA after 30 days (cheap and instantly accessible). Glacier adds restore latency that operators dislike.

4. **Per-tenant CSP / security headers.** Stored in tenant config; SSR Lambda emits per-tenant. Confirm no client requires distribution-level header policies.

5. **SLA and DR posture.** Single-region with PITR is honest at this scale. If any client signs a contract requiring four-nines or RTO <1 hour, multi-region is a major retrofit. Set expectations now.

6. **Tenant analytics.** CloudFront standard logs to S3 + Athena query gives per-tenant traffic. If clients want a real-time dashboard, build with the editor SPA reading aggregated CloudWatch metrics. Defer until a tenant asks.

7. **Cognito hosted UI vs custom.** Recommended: hosted UI for v1. Custom branded login is two weeks of work for cosmetic improvement.

8. **Editor for end visitors (per `briefs/editor-as-demo.md`).** Confirmed browser-local only; no AWS impact. No action needed.

---

## 14. Verification & Acceptance Criteria

The build is complete when all of the following pass:

**Functional**
- [ ] Operator can create a tenant via `ccms tenant create` and reach an HTTPS site within 10 minutes
- [ ] Editor sign-in via Cognito works for users with single and multiple tenant memberships
- [ ] Content edit saves in <500ms (write to DDB), visible on live site within 60s
- [ ] Image upload of a 5MB JPEG completes in <10s end-to-end (upload + derivative gen)
- [ ] Operator can delete a tenant and verify zero residual AWS resources via tag-based sweep

**Non-functional**
- [ ] SSR Lambda cold start <1.0s p95 (with provisioned concurrency: <200ms p95)
- [ ] SSR Lambda warm execution <300ms p95
- [ ] Editor API request latency <250ms p95 (excluding S3 upload time)
- [ ] CloudFront cache hit ratio >85% on static asset paths

**Security**
- [ ] User from Tenant A cannot read content from Tenant B via any documented or undocumented API route
- [ ] All API mutations write to audit log
- [ ] WAF blocks 100% of test attack patterns (SQL injection, XSS, path traversal)
- [ ] No long-lived AWS credentials exist in source or CI configuration
- [ ] All S3 buckets deny public access; CDN access only via OAC

**Operational**
- [ ] All §9.1 alarms verified by induced failures
- [ ] Tenant create/delete is idempotent (re-run after partial failure completes successfully)
- [ ] Rollback procedure documented and tested
- [ ] Cost dashboard accessible to operator; monthly budget alarm at $200

---

## 15. Critical Files to Reference During Implementation

These files in the existing monorepo define the contracts the AWS implementation must adhere to:

| File | Role |
|---|---|
| `packages/core/src/content-source.ts` | The `ContentSource` interface the new `dynamoSource` must implement. **Phase 0 task:** extend with `create` and `delete` methods (current interface only has `get`/`list`/`update`; production write paths and tenant deletion both need create/delete). |
| `packages/core/src/sources/collections.ts` | Reference adapter for filesystem (dev). Production needs **two new adapters** that implement the same interface: `dynamoSource` (used by SSR Lambda for reads and editor API Lambda for reads/writes) and `apiSource` (used by the inline overlay client to POST writes to the editor API). |
| `packages/overlay/src/routes/update.ts` | Current dev-only Astro route. In production this is replaced by the editor API Lambda's `PUT /content/:slug` route; the inline overlay calls that endpoint directly with `Authorization: Bearer <api-jwt>`. |
| `packages/overlay/src/client.ts` | **Production reuse — unchanged client logic.** Same DOM scan, `enterEdit`, blur/escape/enter handlers, status pill. Production differences: source constructor argument (`apiSource` instead of `collectionsSource`), Authorization header read from `<meta name="ccms:editor-token">`. Public demo variant uses `localStorageSource` per [briefs/editor-as-demo.md](briefs/editor-as-demo.md). |
| `packages/overlay/src/integration.ts` | Astro integration that injects the overlay in dev. Production injection is done by the SSR Lambda when it sees a valid editor session cookie (see §5.5 handler). |
| `packages/tokens/` | Build-time token compilation today via `injectScript('page-ssr', ...)`. Production needs runtime compilation in SSR Lambda (Phase 1 task in §12) — `tokensToCss` is already exported and reusable, just needs a per-request compile path with per-tenant memo. |
| `packages/cli/src/registry-loader.ts` | Element distribution; in production the registry is bundled into the SSR Lambda |
| `briefs/editor-as-demo.md` | The inline overlay's public demo variant. Confirmed in production architecture as the conversion mechanic — same overlay client, swapped to `localStorageSource`, no auth, no DDB. |
| `PRODUCT.md` | Editor model is hybrid (hosted SPA + inline overlay) per §5.2. PRODUCT.md's "click to edit on live site" pitch is preserved by the inline surface. |

---

## 16. Appendices

### Appendix A: API surfaces

Two distinct surfaces with different domains and trust models. The inline overlay (§5.2.2) calls the editor API directly with the per-page API JWT minted by the SSR Lambda; the SPA calls it with the Cognito access token.

#### A.1 Editor API Lambda — `api.your-agency.com`

Behind API Gateway HTTP API + Cognito JWT authorizer (or short-lived API JWT for inline overlay calls; both validate against the same JWKS).

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | none | Healthcheck |
| `GET` | `/me` | JWT | Returns user info + tenant memberships |
| `POST` | `/editor/site-token` | JWT + tenant | Issues a 5-min site-edit JWT for the auth bridge (§5.2.3); body `{ tenant, slug }` |
| `GET` | `/content/:slug` | JWT + tenant | Fetch content item |
| `PUT` | `/content/:slug` | JWT + tenant | Save content — upsert (covers both create and update). No cache invalidation. |
| `DELETE` | `/content/:slug` | JWT + tenant | Delete content item |
| `POST` | `/content/:slug/publish` | JWT + tenant | Mark as published, invalidate CDN paths |
| `GET` | `/collections/:name` | JWT + tenant | List collection items |
| `POST` | `/media/upload` | JWT + tenant | Returns presigned PUT URL |
| `GET` | `/media/:sha` | JWT + tenant | Media metadata (polled by SPA after upload — §5.4) |
| `GET` | `/tokens` | JWT + tenant | Returns ccms.tokens.json |
| `PUT` | `/tokens` | JWT + tenant + operator role | Update tokens |
| `POST` | `/preview/:slug` | JWT + tenant | Returns short-lived preview URL |

CORS: `Access-Control-Allow-Origin` reflects request origin if it matches `cms.your-agency.com` or any registered tenant domain. `Access-Control-Max-Age: 86400` to amortize the inline overlay's preflight to one per day per session.

#### A.2 SSR Lambda routes (auth bridge only) — each tenant domain

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/<any>?ccms-editor=<jwt>` | site-edit JWT | Auth bridge entry: validate JWT, set `ccms-editor` cookie, 302 to clean URL |
| `GET` | `/<any>` (cookie present) | `ccms-editor` cookie | Render with overlay script + meta API JWT injected |
| `GET` | `/<any>` (no cookie) | none | Public render (cacheable) |

SSR Lambda has **no write routes**. Inline overlay writes go to the editor API in §A.1.

### Appendix B: CLI commands

| Command | Description |
|---|---|
| `ccms tenant create <id> --domain <domain> [--www]` | Provision new tenant |
| `ccms tenant delete <id> --confirm-domain <domain>` | Tear down tenant |
| `ccms tenant list` | List all tenants with status |
| `ccms tenant info <id>` | Show full tenant config |
| `ccms user invite <email> --tenant <id> --role <editor|operator>` | Invite editor |
| `ccms user remove <email> --tenant <id>` | Remove editor membership |
| `ccms deploy --stage <staging|prod>` | Trigger CI deploy |
| `ccms backup snapshot` | On-demand DDB backup |

### Appendix C: Glossary

| Term | Definition |
|---|---|
| Control plane | Shared resources that manage state (Cognito, API, DDB) |
| Data plane | Resources that serve end-user traffic (CloudFront, SSR Lambda, S3 assets) |
| SAN cert | Subject Alternative Name certificate; one cert covering multiple domains |
| OAC | Origin Access Control; CloudFront's mechanism for authenticating to S3/Lambda origins |
| PKCE | Proof Key for Code Exchange; OAuth flow for public clients (no client secret) |
| EMF | Embedded Metric Format; CloudWatch's structured-log-as-metric protocol |
| PITR | Point-in-Time Recovery; DynamoDB's continuous backup feature |
| GSI | Global Secondary Index; DynamoDB query path beyond the primary key |

---

**End of specification.**
