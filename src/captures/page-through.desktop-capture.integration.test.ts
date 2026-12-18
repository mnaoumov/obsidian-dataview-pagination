/**
 * @file
 *
 * Records the README's hero film: a `Dataview` table of 120 rows shown one page at a time, paged forward with
 * the pager's buttons and back to the first page.
 *
 * It writes PNG frames and a manifest into `demo-films/page-through/` through `startFilm()`, and
 * `npm run capture:films` then encodes them into `images/films/` with `encode-demo-films`. The frames are
 * ignored by git; the GIF, the MP4 and the poster are committed.
 *
 * The note is the demo vault's `01 Tables and lists`, cut to its `dv.table` view so the page fits the frame, and
 * the page sizes are set to start at 10, so a page and its pager fit the frame. **The film ends on the
 * frame it began with**, so the GIF does not jump when it repeats: the last step presses **First**, and every
 * frame is taken with the focus moved off the pressed button.
 *
 * Excluded from `npm run test:integration` by its file name, and routed by file to the `capture-films:desktop`
 * project in `scripts/vitest-config.ts`. It downloads `Dataview` from its `GitHub` release, so it needs network
 * access.
 */

import { startFilm } from '@mnaoumov/obsidian-dev-toolkit/demo-films/film-recorder';
import { join } from 'node:path';
import process from 'node:process';
// Renamed on purpose: a module-scope `sleep` would shadow the Obsidian runtime global the closures call.
import { setTimeout as sleepInNode } from 'node:timers/promises';
import {
  applyObsidianTheme,
  captureObsidianScreenshot,
  evalInObsidian,
  pollInObsidian,
  readPngDimensions
} from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

interface DataviewIndex {
  readonly initialized: boolean;
}

interface DataviewPluginHost {
  readonly index: DataviewIndex;
  readonly updateSettings: (settings: Record<string, boolean>) => Promise<void>;
}

interface PaginationPluginHost {
  readonly pluginSettingsComponent: PaginationSettingsHost;
}

interface PaginationSettingsHost {
  readonly editAndSave: (settingsEditor: (settings: Record<string, boolean | string>) => void) => Promise<void>;
}

/**
 * The README film shape: 1200x720 CSS pixels, shot at scale 2 so it stays sharp on a high-density screen.
 */
const WIDTH_IN_PIXELS = 1200;
const HEIGHT_IN_PIXELS = 720;
const SCALE = 2;

/**
 * Where the pointer rests between clicks: the empty right margin of the note, so no button keeps a hover state or
 * its tooltip.
 */
const POINTER_REST_X = 1100;
const POINTER_REST_Y = 400;

const FILMS_DIRECTORY = join(process.cwd(), 'demo-films');
const FILM_NAME = 'page-through';

const WAIT_TIMEOUT_IN_MILLISECONDS = 60_000;
const TEST_TIMEOUT_IN_MILLISECONDS = 600_000;

/**
 * A render settle: a poll can say the state behind a frame has arrived, never that its pixels have.
 */
const SETTLE_DELAY_IN_MILLISECONDS = 1500;

const DATAVIEW_VERSION = '0.5.70';
const DATAVIEW_RELEASE_URL = `https://github.com/blacksmithgu/obsidian-dataview/releases/download/${DATAVIEW_VERSION}`;

const PLUGIN_ID = 'dataview-pagination';
const PAGE_SIZES = '10, 25, 50';
const ROW_COUNT = 120;

const NOTE_PATH = 'Squares.md';
const NOTE_CONTENT = `# Squares

\`\`\`dataviewjs
const rows = Array.from({ length: ${String(ROW_COUNT)} }, (_, index) => [index + 1, (index + 1) ** 2]);
dv.table(['Number', 'Square'], rows);
\`\`\`
`;

const PAGER_SELECTOR = ':scope .markdown-reading-view .dataview-pagination-pager';

beforeAll(async () => {
  const vault = getTemporaryVault();
  vault.populate({ [NOTE_PATH]: NOTE_CONTENT });
  await vault.syncToDevice();

  await applyObsidianTheme({ theme: 'dark', vaultPath: vaultPath() });

  await evalInObsidian({
    async callback({ app, obsidianModule: { requestUrl }, pageSizes, pluginId, releaseUrl }): Promise<void> {
      const pluginFolder = `${app.vault.configDir}/plugins/dataview`;
      await app.vault.adapter.mkdir(pluginFolder);
      for (const fileName of ['main.js', 'manifest.json', 'styles.css']) {
        const { text } = await requestUrl(`${releaseUrl}/${fileName}`);
        await app.vault.adapter.write(`${pluginFolder}/${fileName}`, text);
      }
      await app.plugins.loadManifests();
      await app.plugins.enablePlugin('dataview');
      // eslint-disable-next-line no-restricted-syntax -- A closure runs inside Obsidian, where no cast helper can be imported, and `Dataview` publishes no plugin type.
      await (app.plugins.getPlugin('dataview') as unknown as DataviewPluginHost).updateSettings({ enableDataviewJs: true });
      // eslint-disable-next-line no-restricted-syntax -- A closure runs inside Obsidian, where the plugin class cannot be imported.
      await (app.plugins.getPlugin(pluginId) as unknown as PaginationPluginHost).pluginSettingsComponent.editAndSave((settings) => {
        Object.assign(settings, { pageSizes });
      });
    },
    input: { pageSizes: PAGE_SIZES, pluginId: PLUGIN_ID, releaseUrl: DATAVIEW_RELEASE_URL },
    vaultPath: vaultPath()
  });

  await pollInObsidian({
    // eslint-disable-next-line no-restricted-syntax -- A closure runs inside Obsidian, where no cast helper can be imported, and `Dataview` publishes no plugin type.
    poll: ({ app }) => (app.plugins.getPlugin('dataview') as unknown as DataviewPluginHost | null)?.index.initialized ?? false,
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the first Dataview index pass',
    until: (isInitialized) => isInitialized,
    vaultPath: vaultPath()
  });

  await evalInObsidian({
    async callback({ app, lib: { useVaultConfig }, notePath }): Promise<void> {
      // Set through the harness rather than `vault.setConfig`, so a late `vault.reloadConfig` cannot undo it before the
      // first frame.
      await useVaultConfig({ values: { showInlineTitle: false } });
      app.updateInlineTitleDisplay();
      // The vault switcher would show the harness's generated `temp-vault-XXXXXX` name.
      const style = createEl('style');
      style.textContent = '.workspace-drawer-vault-switcher, .workspace-drawer-header-switcher, .workspace-sidedock-vault-profile { visibility: hidden; }';
      document.head.append(style);
      app.workspace.leftSplit.collapse();
      app.workspace.rightSplit.collapse();
      const note = app.vault.getFileByPath(notePath);
      if (!note) {
        throw new Error(`No ${notePath}.`);
      }
      await app.workspace.getLeaf(false).openFile(note, { state: { mode: 'preview' } });
    },
    input: { notePath: NOTE_PATH },
    vaultPath: vaultPath()
  });

  await waitForSummary('Page 1 of 12, total items: 120');
}, TEST_TIMEOUT_IN_MILLISECONDS);

describe('desktop demo film', () => {
  it('page-through - a 120-row table read ten rows at a time', async () => {
    const film = await startFilm({ filmsFolder: FILMS_DIRECTORY, name: FILM_NAME, scale: SCALE, theme: 'dark' });

    await film.shot(await shoot(), { caption: 'A 120-row Dataview table, ten rows a page', hold: 2 });

    await clickPagerButton('Next');
    await waitForSummary('Page 2 of 12, total items: 120');
    await film.shot(await shoot(), { caption: 'Next: page 2', hold: 1.5 });

    await clickPagerButton('Last');
    await waitForSummary('Page 12 of 12, total items: 120');
    await film.shot(await shoot(), { caption: 'Last: page 12', hold: 1.5 });

    await clickPagerButton('First');
    await waitForSummary('Page 1 of 12, total items: 120');
    await film.shot(await shoot(), { caption: 'A 120-row Dataview table, ten rows a page', hold: 0.5 });

    const manifest = await film.finish();
    expect(manifest.frames).toHaveLength(4);
  }, TEST_TIMEOUT_IN_MILLISECONDS);
});

/**
 * Clicks a button of the pager the way a user does, then moves the focus and the pointer off it, so no focus ring,
 * hover state or tooltip differs between two frames of the same page.
 *
 * @param label - The button text.
 */
async function clickPagerButton(label: string): Promise<void> {
  await evalInObsidian({
    async callback({ app, buttonLabel, lib: { clickElement, moveMouse }, pagerSelector, restX, restY }): Promise<void> {
      const pagerEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector(pagerSelector);
      const buttonEl = [...(pagerEl?.querySelectorAll<HTMLButtonElement>(':scope .dataview-pagination-navigation button') ?? [])].find((el) => el.textContent === buttonLabel);
      if (!buttonEl) {
        throw new Error(`No ${buttonLabel} button.`);
      }
      await clickElement({ element: buttonEl });
      await moveMouse({ x: restX, y: restY });
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    input: { buttonLabel: label, pagerSelector: PAGER_SELECTOR, restX: POINTER_REST_X, restY: POINTER_REST_Y },
    vaultPath: vaultPath()
  });
}

async function shoot(): Promise<Uint8Array> {
  await evalInObsidian({
    callback({ app }): void {
      const previewEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector<HTMLElement>(':scope .markdown-preview-view');
      if (previewEl) {
        previewEl.scrollTop = 0;
      }
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    vaultPath: vaultPath()
  });
  await sleepInNode(SETTLE_DELAY_IN_MILLISECONDS);

  const bytes = await captureObsidianScreenshot({
    deviceScaleFactor: SCALE,
    heightInPixels: HEIGHT_IN_PIXELS * SCALE,
    vaultPath: vaultPath(),
    widthInPixels: WIDTH_IN_PIXELS * SCALE
  });

  expect(readPngDimensions(bytes)).toStrictEqual({
    heightInPixels: HEIGHT_IN_PIXELS * SCALE,
    widthInPixels: WIDTH_IN_PIXELS * SCALE
  });

  return bytes;
}

function vaultPath(): string {
  return getTemporaryVault().path;
}

async function waitForSummary(expected: string): Promise<void> {
  const summary = await pollInObsidian({
    input: { pagerSelector: PAGER_SELECTOR },
    poll: ({ app, pagerSelector }) =>
      app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector(pagerSelector)?.querySelector(':scope .dataview-pagination-summary')?.textContent
        ?? '',
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: `the pager summary "${expected}"`,
    until: (text) => text === expected,
    vaultPath: vaultPath()
  });
  expect(summary).toBe(expected);
}
