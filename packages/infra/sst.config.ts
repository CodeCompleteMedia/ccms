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
    // No resources yet — Phase 0.3 verifies the empty-stack deploy path.
    //
    // Phase 0.4 scaffolding (uncomment when 0.4 starts):
    //
    // const table = new sst.aws.Dynamo("ccms-prod", {
    //   fields: { pk: "string", sk: "string" },
    //   primaryIndex: { hashKey: "pk", rangeKey: "sk" },
    //   globalIndexes: {
    //     GSI1: {
    //       hashKey: "gsi1pk",
    //       rangeKey: "gsi1sk",
    //       projection: "all",
    //     },
    //   },
    //   pointInTimeRecovery: true,
    //   stream: "none", // Spec §4.3 — streams disabled
    // });
    //
    // const mediaBucket = new sst.aws.Bucket("ccms-media", {
    //   versioning: true,
    // });
    // const assetsBucket = new sst.aws.Bucket("ccms-assets", {
    //   versioning: true,
    // });
    // const editorBucket = new sst.aws.Bucket("ccms-editor-spa");
    //
    // const userPool = new sst.aws.CognitoUserPool("ccms-users", {
    //   usernames: ["email"],
    // });
  },
});
