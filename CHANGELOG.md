# CHANGELOG

## 1.3.0

This release has 1 new feature, 3 fixes and 3 documentation changes. 12 maintenance commits (tests, build, CI, refactoring, dependencies) are not listed.

### New

- **commands:** add `Request a feature` and `Start a discussion`

### Fixed

- **settings:** never save the defaults over settings that could not be read
- **notices:** keep plugin notices until read, close update notice on any button
- **manifest:** give manifest.json the README's one-line description

### Documentation

- **agents:** say that a CI release runs both integration suites
- add .env.example with every key of .env
- **changelog:** list the 1.2.0 feature and fix the merge subjects hid

## 1.2.0

This release has 1 new feature, 1 fix and 3 documentation changes. 8 maintenance commits (tests, build, CI, refactoring, dependencies) are not listed.

### New

- the update notice in the settings links straight to the repository changelog

### Fixed

- keep the pager in place after the first page change, instead of moving up 8px

### Documentation

- document the demo film capture in AGENTS.md
- rewrite the README around the demo film, a quick start and a feature tour
- build the documentation site from the demo vault

## 1.1.0

This release has 3 new features, 1 fix and 7 documentation changes. 5 maintenance commits (tests, build, CI, refactoring, dependencies) are not listed.

### New

- announce page changes to screen readers and label the pager controls
- optionally scroll the view top into sight after a page change
- pager placement setting, below, above or both

### Fixed

- **deps:** float @mnaoumov/typescript-dev-toolkit to ^11.1.2

### Documentation

- sign the license as Michael Naumov
- **readme:** add the missing comma to the Debugging section
- write command names as one code span
- **readme:** recapture the mobile screenshots with the Controls position setting
- say the Open demo vault command is desktop-only
- **readme:** refresh the See also section with Bases Plus
- **readme:** switch to the plugin badge line

## 1.0.1

This release has 1 fix and 5 documentation changes. 9 maintenance commits (tests, build, CI, refactoring, dependencies) are not listed.

### Fixed

- **test:** hold the test:coverage gate at 100%

### Documentation

- **readme:** link the community directory listing in Installation
- **readme:** show the Buy Me a Coffee button in the Support section
- **readme:** add the mobile screenshots and their Android capture suite
- add desktop screenshots to the README
- link the changelog from the README

## 1.0.0

This release has 1 new feature.

### New

- paginate `Dataview` tables and lists
