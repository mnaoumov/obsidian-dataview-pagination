# Dataview Pagination

Follow the shared Obsidian workspace conventions.

## Architecture

- `src/pagination.ts` is pure paging arithmetic and the parser for the page-size setting.
- `src/paged-view-component.ts` draws one page and the pager. It gives every page its own child component, so what the previous page rendered unloads with it. It keeps each pager's controls in the document and updates them in place, because `Dataview` refreshes a DQL view after any change in the vault (a `dataviewjs` view runs its script again and gets a new pager instead): only the page number buttons are replaced, and only when the page or the page count changes. The focus moves to the matching button, or to the current page's button, before its own is removed or disabled. Each pager is a labelled `nav` landmark. A single visually hidden `role="status"` live region sits outside the pagers, so two pagers announce a page change once. It is written only when its text changes, so a refresh that keeps the page stays silent.
- `src/paged-query-component.ts` runs a DQL `TABLE` or `LIST` through `api.query`, and re-runs it on `dataview:refresh-views` and when a hidden view is shown, the two triggers `Dataview`'s own renderer uses. A query that fails goes back to `Dataview`'s `execute`, so the error text stays its own.
- `src/block-views.ts` carries the page and the page size over when `Dataview` refreshes a `dataviewjs` block or an inline `$=` query. Every run of the script is one `render()` call on the same renderer, the component `dv.table`, `dv.list` and `dv.execute` pass on, so that method is wrapped on the instance: a call unloads the views of the earlier run, and the n-th view of each kind in the new run starts where the n-th of that kind was. Do not guess the run from the DOM instead: a view that failed, is still being queried or was moved into a wrapper looks present after the block was emptied. A view drawn after the script ended starts on page 1, because it answers something the reader did, such as picking a filter.
- `src/dataview-pagination-component.ts` patches `api.execute`, `api.table` and `api.list` on the instance. It reads the API through `obsidian-lib`'s `DATAVIEW_PLUGIN_ADAPTER` as an optional dependency (`watchThirdPartyPluginApi`), re-patching on each change, and also on `dataview:api-ready` and layout ready, because `Dataview` is not built on `obsidian-lib`. `TASK` and `CALENDAR` queries pass through.

`TableGrouping` and the list renderer are bundled inside `Dataview`, so nothing can patch them. Instead, each page is drawn by calling `api.table` or `api.list` with only that page's rows. That is why `renderUnpaged` exists: without its flag, the slice would be paged a second time.

The stylesheet hides `Dataview`'s result count in the table heading while a view is paged, because it would show one page's rows; the pager's summary shows the total.

## Scope

`Dataview` only, pagination only, global settings only. The reasoning, and what was found about Datacore, Bases and Markdown tables, is recorded in the task that created this plugin. `Datacore` pages by default and core Bases tables are virtualized.

## The documentation site

- **`https://mnaoumov.dev/obsidian-dataview-pagination/` is the demo vault, built by `npm run docs:build`** (`@mnaoumov/obsidian-dev-toolkit`'s `buildPluginDocsSite`, configured in `scripts/docs-site-config.ts`). `00 Start.md` is the index and every other root note a guide page, so the README's `More:` and Documentation links point at `guides/<slug>/`, the slug being the note name without its number. Rename a note and those links break.
- **`.github/workflows/build-pages.yml` deploys it** on a published release and on a manual dispatch from `main` (`gh workflow run build-pages.yml --ref main`). Pages takes its source from `GitHub Actions`. The build owns `docs/src/content/docs/index.md`, `guides/`, `vault/`, `docs/public/vault-files/` and `docs/public/og/`, all gitignored.

## Releasing

- **Cut a release on CI: `gh workflow run release.yml -f bump=patch` (or `minor`, `major`, an exact version).** `.github/workflows/release.yml` calls the toolkit's reusable `obsidian-plugin-release.yml` in bump mode, which runs the gate and `npm run test:integration:desktop` under xvfb, then `npm run test:integration:android` on an emulator, on the head of `main` before it tags, publishes and fast-forwards `main`. `-f dry-run=true` stops after the release script's dry run and pushes nothing.
- A local `npm run release` (the script was `version` before `typescript-dev-toolkit` 14 refused that name) publishes by itself, and `.github/workflows/attest-release-assets.yml` attests its assets on `release: published` (dispatch it with `-f tag=<x.y.z>` for a release whose attest run never happened). `release.yml` has no tag-push trigger, because on a push the boolean `dry-run` input gets `''` and the run fails at startup.
- `sass-embedded` is held at `~1.109.0` because `vite` 8 does not yet admit 2 as a peer, and `satteri` at `~0.11.7` because `typescript-dev-toolkit` 18.1 does not yet admit 0.12. A caret range is not enough: the dependency sweep floats a caret to the next major (or the next 0.x minor) and then fails on the peer conflict. Each hold has a `pinned-versions.json` entry whose check says when it can go back to a caret.

## Validation

The standard gate, plus `npm run test:integration:desktop` and `npm run test:integration:android`, whose suites download `Dataview` 0.5.70 from its `GitHub` release into the test vault. Both need network access, and the Android one boots the shared `obsidian_test` AVD. The Android suite only proves that a DQL table pages on a phone; page size, jump to page, refresh and the error fallback are covered on desktop. `src/dataview-api.ts` narrows the adapter's `@mnaoumov/obsidian-dataview` type to the members the patches use, for the reasons its TSDoc gives (the upstream type is a class the test fakes cannot implement, and its `execute` and `query` types are wider than the patches handle).

A test that creates a note and then clicks in it calls `waitUntilIndexed` before opening it. `Dataview` indexes a new note asynchronously, and a view opened first is drawn again when the index catches up, sometimes milliseconds after the first draw. A page number button or a row the test just found can then leave the document, and `clickElement` fails with `it is not in the document`. It shows on a slow runner, seldom on a desktop.

`npm run capture:screenshots` regenerates `images/screenshots/screenshot-desktop-*.png` for the README and the listing, from `src/screenshots.desktop-capture.integration.test.ts`, then `screenshot-mobile-*.png` from `src/screenshots.android-capture.integration.test.ts`. The Android project, `capture-screenshots:android`, boots the 900x1600 `obsidian_screenshots` AVD, whose Obsidian must be at least the manifest's `minAppVersion` (`provision-obsidian-avd.ps1 -AvdName obsidian_screenshots`). No standard project collects either file, so the gate never rewrites the images.

`npm run capture:films` records the README's hero film from `src/captures/page-through.desktop-capture.integration.test.ts` (the `capture-films:desktop` project) and encodes it into `images/films/` with `encode-demo-films --loop=fail`; run `npm run build` first. The film is shot at scale 2 and must end on the frame it began with, so the test rests the pointer off the pager after each click, or a button tooltip breaks the loop.
