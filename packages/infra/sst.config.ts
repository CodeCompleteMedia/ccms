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

    // === Phase 1 §3 — SSR Lambda for tenant sites ===
    // (Defined before §2 so the API Lambda can reference web.nodes.cdn.id
    //  for CloudFront invalidation on publish.)

    const web = new sst.aws.Astro("ccms-web", {
      path: "../../apps/web",
      // Read-only DDB access — spec §6.3.
      permissions: [
        {
          actions: ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:BatchGetItem"],
          resources: [table.arn, $interpolate`${table.arn}/index/*`],
        },
      ],
      environment: {
        CCMS_TABLE_NAME: table.name,
        CCMS_DEFAULT_TENANT_ID: "default",
      },
    });

    // === Phase 1 §2 — Editor API Lambda ===

    const apiHandler = new sst.aws.Function("ccms-api-handler", {
      handler: "../../packages/server/src/api/handler.handler",
      link: [table],
      permissions: [
        {
          // §2.4 — invalidate paths on the data-plane distribution after
          // publish. CloudFront resource ARNs aren't deterministically
          // scopable here without circular dep on the distribution; '*' is
          // acceptable since the only CloudFront action granted is
          // CreateInvalidation on a single distribution we own.
          actions: ["cloudfront:CreateInvalidation"],
          resources: ["*"],
        },
      ],
      environment: {
        CCMS_TABLE_NAME: table.name,
        CCMS_WEB_DISTRIBUTION_ID: web.nodes.cdn.nodes.distribution.id,
      },
    });

    const api = new sst.aws.ApiGatewayV2("ccms-api", {
      cors: {
        allowMethods: ["*"],
        allowHeaders: ["Authorization", "Content-Type", "X-CCMS-Tenant"],
        allowOrigins: ["*"],
        allowCredentials: false,
        maxAge: "24 hours",
      },
    });

    // §2.6 / §2.1 — Cognito JWT authorizer. Routes that need a logged-in
    // user attach it; /health stays open. OPTIONS preflights bypass the
    // authorizer automatically in API Gateway HTTP API.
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
    // Single greedy route covers GET/PUT/DELETE /content/:slug and
    // POST /content/:slug/publish — handler.ts does the per-method routing.
    api.route("ANY /content/{proxy+}", apiHandler.arn, { auth });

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
