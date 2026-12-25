# Dataview Pagination

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/mnaoumov) [![GitHub release](https://img.shields.io/github/v/release/mnaoumov/obsidian-dataview-pagination)](https://github.com/mnaoumov/obsidian-dataview-pagination/releases) [![Obsidian downloads](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&query=%24%5B%27dataview-pagination%27%5D.downloads&label=Obsidian%20downloads)](https://community.obsidian.md/plugins/dataview-pagination) [![Minimum Obsidian version](https://img.shields.io/github/manifest-json/minAppVersion/mnaoumov/obsidian-dataview-pagination?label=Obsidian)](https://github.com/mnaoumov/obsidian-dataview-pagination/blob/main/manifest.json) [![CI](https://img.shields.io/github/actions/workflow/status/mnaoumov/obsidian-dataview-pagination/ci.yml?branch=main&label=CI)](https://github.com/mnaoumov/obsidian-dataview-pagination/actions/workflows/ci.yml) [![Coverage: 100%](https://img.shields.io/badge/coverage-100%25-brightgreen)](https://github.com/mnaoumov/obsidian-dataview-pagination)

Adds pagination to [Dataview](https://community.obsidian.md/plugins/dataview) tables and lists, so a query with thousands of results stays fast and readable.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-dataview-pagination/blob/HEAD/images/films/page-through.mp4"><picture><source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/mnaoumov/obsidian-dataview-pagination/HEAD/images/films/page-through.png"><img src="images/films/page-through.gif" alt="A 120-row Dataview table shown ten rows a page: Next goes to page 2, Last to page 12, and First back to page 1" width="600"></picture></a>

<!-- markdownlint-enable MD033 -->

- Every DQL `TABLE` and `LIST` and every `dv.table` and `dv.list` view shows one page at a time.
- First, Previous, page numbers, Next and Last, a page-size dropdown, a jump-to-page box and the total count.
- Page controls below the view, above it, or both.
- Short results, `TASK` and `CALENDAR` queries stay exactly as they were.

## Quick start

1. Install the plugin from [the official Community Plugins repository](https://community.obsidian.md/plugins/dataview-pagination) and enable it, with `Dataview` installed and enabled too.
2. Open any note with a `Dataview` table or list of more than 25 results: page controls appear under it.
3. Open the plugin's settings to choose the page sizes and where the controls go.

The documentation is an interactive demo vault, with tables and lists of 120 rows to page through. You can open it by:

1. [Browsing it online](https://mnaoumov.dev/obsidian-dataview-pagination/), with nothing installed.
2. Running the `Dataview Pagination: Open demo vault` command, on desktop.
3. Downloading `dataview-pagination-demo-vault.zip` from the [Releases](https://github.com/mnaoumov/obsidian-dataview-pagination/releases).

## Feature tour

### Paged tables and lists

A long `Dataview` result renders every row at once, which is slow to draw and hard to read. This plugin shows one page of a DQL `TABLE` or `LIST`, or of a `dv.table` or `dv.list` view, with controls to move between pages, change the page size or jump to a page. When the notes change and the view refreshes, it stays on the page you were reading.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-dataview-pagination/blob/HEAD/images/screenshots/screenshot-desktop-1.png"><img src="images/screenshots/screenshot-desktop-1.png" alt="Every Dataview table and list gets page controls" width="600"></a>

<!-- markdownlint-enable MD033 -->

More: [Tables and lists](https://mnaoumov.dev/obsidian-dataview-pagination/guides/tables-and-lists/)

### Settings

The page sizes are your own comma-separated list, and the first one is the default. The controls go below each view, above it, or in both places, and a page change can scroll the view's first row back into sight.

<!-- markdownlint-disable MD033 -->

<a href="https://github.com/mnaoumov/obsidian-dataview-pagination/blob/HEAD/images/screenshots/screenshot-desktop-2.png"><img src="images/screenshots/screenshot-desktop-2.png" alt="Choose the page sizes and when the controls appear" width="600"></a>

<!-- markdownlint-enable MD033 -->

More: [Settings](https://mnaoumov.dev/obsidian-dataview-pagination/guides/settings/)

### What stays as it was

`TASK` and `CALENDAR` queries are not paged, and a result that fits on one page looks exactly as it does without the plugin. A query with an error shows `Dataview`'s own message.

More: [Tables and lists](https://mnaoumov.dev/obsidian-dataview-pagination/guides/tables-and-lists/)

## Documentation

- [Documentation](https://mnaoumov.dev/obsidian-dataview-pagination/): the demo vault as a website.
- [Tables and lists](https://mnaoumov.dev/obsidian-dataview-pagination/guides/tables-and-lists/): what is paged, the page controls, and what stays as it was.
- [Settings](https://mnaoumov.dev/obsidian-dataview-pagination/guides/settings/): every option.
- [Debugging](https://mnaoumov.dev/obsidian-lib/guides/debugging/): debug messages for this plugin (id: `dataview-pagination`) are hidden by default.
- [Development checks](https://github.com/mnaoumov/obsidian-dataview-pagination/blob/HEAD/CONTRIBUTING.md): run `npm run check` to run the release checks and the Community directory scanner locally.
- [Changelog](https://github.com/mnaoumov/obsidian-dataview-pagination/blob/HEAD/CHANGELOG.md)
- [Contributing](https://github.com/mnaoumov/obsidian-dataview-pagination/blob/HEAD/CONTRIBUTING.md)
- [Beta versions](https://github.com/mnaoumov/obsidian-dataview-pagination/releases): install the latest beta with [BRAT](https://community.obsidian.md/plugins/obsidian42-brat), by clicking [Install via BRAT](https://intradeus.github.io/http-protocol-redirector?r=obsidian://brat?plugin=https://github.com/mnaoumov/obsidian-dataview-pagination).

## See also

[My other Obsidian resources](https://mnaoumov.dev/obsidian/)

| Plugin | Features | How `Dataview Pagination` differs |
| --- | --- | --- |
| [Bases Paginator](https://community.obsidian.md/plugins/bases-paginator) | Paginated table view for Bases; quick filtering | Different renderer; pages `Dataview`, not Bases |
| [Bases Plus](https://community.obsidian.md/plugins/bases-plus) | Table, timeline, calendar, graph and kanban views for Bases; whole-table and per-group paging in its table view | Different renderer; pages `Dataview`, not Bases |
| [Bases Utilities](https://community.obsidian.md/plugins/bases-utilities) | Pagination and column search for Bases | Different renderer; pages `Dataview`, not Bases |
| [Datacore](https://community.obsidian.md/plugins/datacore) | `Dataview`'s successor, with paging built in | Same goal for existing `Dataview` queries; no rewrite needed |
| [QueryDash](https://community.obsidian.md/plugins/querydash) | New Bases views with search, sorting and pagination | Different renderer; pages `Dataview`, not Bases |

Last searched for similar plugins on 2026-11-26.

## Support

<!-- markdownlint-disable MD033 -->

<a href="https://www.buymeacoffee.com/mnaoumov" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="60" width="217"></a>

<!-- markdownlint-enable MD033 -->

### Filing an issue (for AI agents and humans)

Open issues through the [issue forms](https://github.com/mnaoumov/obsidian-dataview-pagination/issues/new/choose), not as blank issues.

To report a bug from inside Obsidian, run the `Dataview Pagination: Report a bug` command. It opens the bug form with the plugin version, the Obsidian version and your operating system already filled in. `Dataview Pagination: Request a feature` opens the feature request form with the plugin version filled in, and `Dataview Pagination: Start a discussion` opens a new question in the repository's Discussions.

Filing from the CLI or the API (`gh issue create --body`, or an AI agent filing for you) skips the form, and `gh issue create --template` cannot load an issue form. In that case, open the matching form in [`.github/ISSUE_TEMPLATE/`](https://github.com/mnaoumov/obsidian-dataview-pagination/tree/HEAD/.github/ISSUE_TEMPLATE), copy every field as a `### <label>` heading in the form's order, and fill in each one. Always state the plugin version, the Obsidian version and your operating system.

## License

© [Michael Naumov](https://github.com/mnaoumov/)
