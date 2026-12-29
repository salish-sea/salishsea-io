# 144 — `infra/` runs its CDK app with Node's type stripping and its tests with vitest

**Status:** accepted · **Decided:** 2026-12-20 · **Work:** bd `salish-a5uj`

## Context

`infra/` was held on TypeScript 6 (#711) while the site moved to 7. Its tests ran under ts-jest, and `cdk.json` ran the CDK app with ts-node. Both work through TypeScript's JavaScript compiler API, which the TypeScript 7 package no longer includes. ts-jest 29 asks for `typescript <7`, and ts-node sees few releases.

`infra/` holds two kinds of code. The CDK app (`bin/infra.ts`, `lib/infra-stack.ts`) runs only on the machine that synthesizes the stack. The card renderer (`lib/card-renderer/`) is compiled by `tsc` and shipped as a CommonJS Lambda bundle (`scripts/bundle-card-renderer.mjs`).

## Decision

**Node runs the CDK app straight from its TypeScript source** (`"app": "node bin/infra.ts"`). Node 26, which `.nvmrc` names, strips the types itself. `erasableSyntaxOnly` makes `tsc` refuse any syntax that Node can't strip, such as enums. Every relative import names its `.ts` file, as the site's do, because Node doesn't look for one in place of `.js`. `rewriteRelativeImportExtensions` turns these imports back into `.js` in what `tsc` emits.

**`infra/` is an ES module package (`"type": "module"`), and `lib/card-renderer/` is CommonJS** by a `package.json` of its own. Node runs a `.ts` file that has `import` statements as an ES module, so the CDK app has to be one, and `lib/infra-stack.ts` reads `import.meta.dirname` instead of `__dirname`. The card renderer stays CommonJS so that the Lambda code `tsc` emits is unchanged apart from the names of its local variables.

**The tests run under vitest,** as the site's do. `vitest.config.ts` names the `.ts` test files, so the `.js` copies that `tsc` emits beside them never run. `pnpm test` type-checks with `tsc --noEmit` first.

The synthesized template is the same as before, apart from the card renderer's asset hash. The bundle's code differs only in variable names such as `mercator_ts_1`, which `tsc` takes from the import path, and in its inline source maps.

## Rejected

- **Node's own test runner:** it needs no dependency, but tests in the two projects would then be written against two different APIs, and the move would rewrite `vi.mock`'s module mocks in `handler.test.ts` by hand.
- **tsx, or another loader, in place of ts-node:** a dependency to do what Node does on its own.
- **An ES module card renderer:** it would change the Lambda's module format in the same change as the toolchain, so a fault in either would look like the other.
- **`.mts` files for the CDK app alone,** leaving the package's type unset: it works, but it renames two files and leaves the site and `infra/` naming modules two ways.
