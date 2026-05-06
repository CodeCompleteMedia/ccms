/// <reference path="./.sst/platform/config.d.ts" />

// CCMS infrastructure as code.
// See CCMS-AWS-SPEC.md and CCMS-AWS-PHASE-1-CHECKLIST.md for the full plan.
//
// Note: this file is validated by `sst deploy` (which runs its own
// typecheck against SST's bundled platform definitions). The workspace's
// `pnpm typecheck` deliberately skips this package — running tsc against
// SST's vendored .sst/platform internals fights with our strict
// `tsconfig.base.json` (verbatimModuleSyntax, noImplicitOverride, etc.),
// and the result is whack-a-mole on upstream code we don't own.

export default $config({
  app(input) {
    return {
      name: "ccms",
      removal: input?.stage === "prod" ? "retain" : "remove",
      protect: input?.stage === "prod",
      home: "aws",
      providers: {
        aws: {
          region: "us-west-2",
          // Locally: set AWS_PROFILE=ccms-dev (per CCMS-AWS-SPEC.md §0.1).
          // In CI: leave AWS_PROFILE unset; credentials come from the
          // OIDC-assumed github-actions-deployer role (§8.2).
          ...(process.env.AWS_PROFILE
            ? { profile: process.env.AWS_PROFILE }
            : {}),
        },
      },
    };
  },
  async run() {
    // Phase 0.4 — bare resources, no custom domains (those land in §0.5).

    // Single-table DynamoDB per spec §4.4.
    // Streams stay disabled (spec §4.3 H3 fix — audit writes are explicit).
    const table = new sst.aws.Dynamo("ccms-prod", {
      fields: {
        pk: "string",
        sk: "string",
        gsi1pk: "string",
        gsi1sk: "string",
      },
      primaryIndex: { hashKey: "pk", rangeKey: "sk" },
      globalIndexes: {
        GSI1: {
          hashKey: "gsi1pk",
          rangeKey: "gsi1sk",
          projection: "all",
        },
      },
      transform: {
        table: {
          pointInTimeRecovery: { enabled: true },
        },
      },
    });

    // Two persistent buckets per spec §4.3. Public access blocked by SST
    // default; CloudFront OAC will be wired up in Phase 1. The editor-SPA
    // bucket is managed by sst.aws.StaticSite below (§0.5).
    const mediaBucket = new sst.aws.Bucket("ccms-media", {
      versioning: true,
    });
    const assetsBucket = new sst.aws.Bucket("ccms-assets", {
      versioning: true,
    });

    // Cognito user pool per spec §4.5. Hosted UI custom domain
    // (auth.your-agency.com) is deferred until an agency domain is
    // registered — for now we use Cognito's prefix domain (§0.5 below).
    const userPool = new sst.aws.CognitoUserPool("ccms-users", {
      usernames: ["email"],
      transform: {
        userPool: {
          passwordPolicy: {
            minimumLength: 12,
            requireLowercase: true,
            requireUppercase: true,
            requireNumbers: true,
            requireSymbols: true,
          },
          mfaConfiguration: "OPTIONAL",
          softwareTokenMfaConfiguration: { enabled: true },
        },
      },
    });

    // §0.5 — Editor SPA login shell.
    //
    // No agency domain is registered yet, so:
    //   - Cognito hosted UI uses a prefix domain (ccms-<stage>-<account>.auth.<region>.amazoncognito.com)
    //   - Editor SPA gets the default CloudFront URL from sst.aws.StaticSite
    //
    // Two-pass deploy: first run uses the placeholder callback URL below
    // and emits editorUrl in outputs; second run is invoked with
    // CCMS_EDITOR_URL set to that value, which updates the Cognito app
    // client's callback so the PKCE flow works.
    const accountId = aws.getCallerIdentityOutput({}).accountId;

    const userPoolDomain = new aws.cognito.UserPoolDomain(
      "ccms-userpool-domain",
      {
        domain: $interpolate`ccms-${$app.stage}-${accountId}`,
        userPoolId: userPool.id,
      },
    );

    const callbackUrl = process.env.CCMS_EDITOR_URL ?? "https://localhost/";

    const editorClient = new aws.cognito.UserPoolClient("ccms-editor-client", {
      userPoolId: userPool.id,
      name: $interpolate`ccms-${$app.stage}-editor`,
      generateSecret: false,
      explicitAuthFlows: ["ALLOW_USER_SRP_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
      allowedOauthFlows: ["code"],
      allowedOauthFlowsUserPoolClient: true,
      allowedOauthScopes: ["openid", "email", "profile"],
      callbackUrls: [callbackUrl],
      logoutUrls: [callbackUrl],
      supportedIdentityProviders: ["COGNITO"],
      preventUserExistenceErrors: "ENABLED",
      accessTokenValidity: 60,
      idTokenValidity: 60,
      refreshTokenValidity: 30,
      tokenValidityUnits: {
        accessToken: "minutes",
        idToken: "minutes",
        refreshToken: "days",
      },
    });

    const editorSite = new sst.aws.StaticSite("ccms-editor-spa", {
      path: "../../apps/editor",
      build: {
        command: "pnpm build",
        output: "dist",
      },
      environment: {
        PUBLIC_COGNITO_DOMAIN: $interpolate`${userPoolDomain.domain}.auth.us-west-2.amazoncognito.com`,
        PUBLIC_COGNITO_CLIENT_ID: editorClient.id,
        PUBLIC_AWS_REGION: "us-west-2",
      },
    });

    // === Phase 1 auth bridge — KMS asymmetric key for short-lived JWTs ===
    //
    // Used by:
    //   - Editor API:   sign 5-min site-edit tokens (POST /editor/site-token)
    //   - SSR Lambda:   verify site-edit tokens; sign 10-min overlay tokens
    //                   per render
    //   - Editor API:   verify overlay tokens on /content/* writes
    //
    // RSA_2048 is the smallest key size accepted for SIGN_VERIFY usage and
    // matches what the API Gateway JWT authorizer expects when we eventually
    // route overlay JWTs through it (we don't here; we verify in-handler).
    const editorJwtKey = new aws.kms.Key("ccms-editor-jwt-key", {
      description: "Signing key for short-lived editor session JWTs (spec §5.2.3).",
      keyUsage: "SIGN_VERIFY",
      customerMasterKeySpec: "RSA_2048",
      enableKeyRotation: false, // KMS doesn't rotate asymmetric keys; rotate by replacement.
    });
    const editorJwtKeyAlias = new aws.kms.Alias("ccms-editor-jwt-key-alias", {
      name: $interpolate`alias/ccms-${$app.stage}-editor-jwt`,
      targetKeyId: editorJwtKey.keyId,
    });

    // === Phase 1 §2 — API Gateway (declared first so web env can reference api.url) ===

    const api = new sst.aws.ApiGatewayV2("ccms-api", {
      cors: {
        allowMethods: ["*"],
        allowHeaders: ["Authorization", "Content-Type", "X-CCMS-Tenant"],
        allowOrigins: ["*"],
        allowCredentials: false,
        maxAge: "24 hours",
      },
    });

    // === Phase 1 §3 — SSR Lambda for tenant sites ===

    const web = new sst.aws.Astro("ccms-web", {
      path: "../../apps/web",
      permissions: [
        // Read content + tenant config (spec §6.3 read-only posture).
        {
          actions: ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:BatchGetItem"],
          resources: [table.arn, $interpolate`${table.arn}/index/*`],
        },
        // Write/read SESSION#* items only (auth bridge cookie sessions).
        // SST permissions don't accept conditions directly; the IAM-level
        // narrowing to LeadingKeys=SESSION#* lands when we wire §3.9. For
        // now, the application-level wrapper is the active control —
        // only the bridge module touches these keys.
        {
          actions: ["dynamodb:PutItem", "dynamodb:DeleteItem"],
          resources: [table.arn],
        },
        // Sign overlay JWTs (one per render); verify site-edit JWTs.
        {
          actions: ["kms:Sign", "kms:GetPublicKey", "kms:Verify"],
          resources: [editorJwtKey.arn],
        },
      ],
      environment: {
        CCMS_TABLE_NAME: table.name,
        CCMS_DEFAULT_TENANT_ID: "default",
        CCMS_EDITOR_JWT_KEY_ID: editorJwtKey.keyId,
        CCMS_API_URL: api.url,
      },
    });

    // === Phase 1 §2 — Editor API Lambda ===

    const apiHandler = new sst.aws.Function("ccms-api-handler", {
      handler: "../../packages/server/src/api/handler.handler",
      link: [table],
      permissions: [
        {
          // §2.4 — invalidate paths on the data-plane distribution after
          // publish. '*' is acceptable since the only CloudFront action
          // granted is CreateInvalidation on a single distribution we own.
          actions: ["cloudfront:CreateInvalidation"],
          resources: ["*"],
        },
        {
          // Verify overlay JWTs from inline editor saves.
          actions: ["kms:GetPublicKey", "kms:Verify"],
          resources: [editorJwtKey.arn],
        },
        {
          // Sign site-edit JWTs returned from POST /editor/site-token.
          actions: ["kms:Sign"],
          resources: [editorJwtKey.arn],
        },
      ],
      environment: {
        CCMS_TABLE_NAME: table.name,
        CCMS_WEB_DISTRIBUTION_ID: web.nodes.cdn.nodes.distribution.id,
        CCMS_EDITOR_JWT_KEY_ID: editorJwtKey.keyId,
        // Used by aws-jwt-verify on /content/* (in-handler Cognito verification).
        CCMS_USER_POOL_ID: userPool.id,
        CCMS_COGNITO_CLIENT_ID: editorClient.id,
      },
    });

    // §2.6 / §2.1 — Cognito JWT authorizer. Gates SPA-only routes
    // (/me, /editor/site-token). /content/* uses in-handler verification
    // because it needs to accept BOTH Cognito tokens (SPA writes) and
    // KMS-signed overlay tokens (inline editor writes) — API Gateway's
    // built-in JWT authorizer only supports a single issuer.
    const cognitoAuth = api.addAuthorizer({
      name: "cognito",
      jwt: {
        issuer: $interpolate`https://cognito-idp.us-west-2.amazonaws.com/${userPool.id}`,
        audiences: [editorClient.id],
      },
    });

    const auth = { jwt: { authorizer: cognitoAuth.id } };

    api.route("GET /health", apiHandler.arn);
    api.route("GET /me", apiHandler.arn, { auth });
    api.route("POST /editor/site-token", apiHandler.arn, { auth });
    // No API-Gateway authorizer here — handler verifies both Cognito and
    // overlay JWTs internally. Authorization-header check is mandatory in
    // the handler; missing/invalid → 401.
    api.route("ANY /content/{proxy+}", apiHandler.arn);

    return {
      tableName: table.name,
      mediaBucketName: mediaBucket.name,
      assetsBucketName: assetsBucket.name,
      userPoolId: userPool.id,
      cognitoDomain: $interpolate`${userPoolDomain.domain}.auth.us-west-2.amazoncognito.com`,
      cognitoClientId: editorClient.id,
      editorUrl: editorSite.url,
      apiUrl: api.url,
      webUrl: web.url,
    };
  },
});
