# CDK infrastructure

CloudFront, the card renderer that draws link-preview images, and the buckets around them. CloudFront's default origin is the `salishsea-io` Fly app, which serves the site, the read-path build's files and the Darwin Core archive, and writes a map link's preview tags into the page ([decisions 061](../docs/decisions/061-ingest-and-derivation-move-into-the-build.md) and [129](../docs/decisions/129-a-map-links-preview-is-in-the-page-itself-and-the-edge-function-goes.md)). A push to `main` deploys both this stack and the Fly app; see the [deploys runbook](../docs/runbook/deploys.md#the-site-people-see-is-the-fly-app-and-the-same-workflow-deploys-it).
The `cdk.json` file tells the CDK Toolkit how to execute this app.

This is a **separate pnpm project** from the repo root, not a workspace member:
it has its own `pnpm-lock.yaml` and its own `pnpm-workspace.yaml`, and needs its
own `pnpm install` run from this directory. See
[decision 025](../docs/decisions/025-pnpm-over-npm.md) for why.

## Useful commands

* `pnpm install`      install this project's dependencies (run from `infra/`)
* `pnpm build`        compile typescript and stage the card-renderer bundle
* `pnpm watch`        watch for changes and compile
* `pnpm test`         type-check, then run the unit tests with vitest
* `pnpm exec cdk deploy`  deploy this stack to your default AWS account/region
* `pnpm exec cdk diff`    compare deployed stack with current state
* `pnpm exec cdk synth`   emit the synthesized CloudFormation template
