/// <reference path="./.sst/platform/config.d.ts" />

// CCMS infrastructure as code.
// See CCMS-AWS-SPEC.md and CCMS-AWS-PHASE-1-CHECKLIST.md for the full plan.
// Phase 0.3: this file deploys an empty stack to verify SST + AWS wiring.
// Phase 0.4 will uncomment the resource scaffolding below.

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

    // Three buckets per spec §4.3. Public access blocked by SST default;
    // CloudFront OAC will be wired up in Phase 1.
    const mediaBucket = new sst.aws.Bucket("ccms-media", {
      versioning: true,
    });
    const assetsBucket = new sst.aws.Bucket("ccms-assets", {
      versioning: true,
    });
    const editorBucket = new sst.aws.Bucket("ccms-editor-spa");

    // Cognito user pool per spec §4.5. Hosted UI custom domain
    // (auth.your-agency.com) is deferred to §0.5 — registration + ACM cert
    // require a registered domain.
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

    return {
      tableName: table.name,
      mediaBucketName: mediaBucket.name,
      assetsBucketName: assetsBucket.name,
      editorBucketName: editorBucket.name,
      userPoolId: userPool.id,
    };
  },
});
