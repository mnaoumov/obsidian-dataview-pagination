import {
  evalInObsidian,
  pollInObsidian
} from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

// Isolation: `npx vitest run --project integration-tests:desktop src/dataview-pagination.desktop.integration.test.ts`.

interface DataviewIndex {
  readonly initialized: boolean;
  readonly pages: ReadonlyMap<string, unknown>;
}

interface DataviewPaginationPluginHost {
  readonly pluginSettingsComponent: DataviewPaginationSettingsHost;
}

interface DataviewPaginationSettingsHost {
  readonly editAndSave: (settingsEditor: (settings: Record<string, boolean | string>) => void) => Promise<void>;
}

interface DataviewPluginHost {
  readonly index: DataviewIndex;
  readonly updateSettings: (settings: Record<string, boolean>) => Promise<void>;
}

interface PagerCounts {
  readonly above: number;
  readonly below: number;
}

interface ViewTopPosition {
  readonly scrollTop: number;
  readonly viewTop: number;
  readonly visibleBottom: number;
  readonly visibleTop: number;
}

const DATAVIEW_VERSION = '0.5.70';
const DATAVIEW_RELEASE_URL = `https://github.com/blacksmithgu/obsidian-dataview/releases/download/${DATAVIEW_VERSION}`;
const ITEM_COUNT = 120;
const ADDED_ITEM_COUNT = 10;
const PAGE_SIZE = 25;
const LARGER_PAGE_SIZE = 50;
const JUMP_PAGE = 4;
const LONG_PAGE_COUNT = 20;
const LONG_ITEM_COUNT = LONG_PAGE_COUNT * PAGE_SIZE;
const PAGED_VIEW_COUNT = 3;
const POLL_TIMEOUT_IN_MILLISECONDS = 30_000;
const TEST_TIMEOUT_IN_MILLISECONDS = 120_000;
const NUMBERS_PATH = 'Numbers.md';

const VIEWS_NOTE_PATH = 'Views.md';
const VIEWS_NOTE_CONTENT = `\`\`\`dataview
TABLE WITHOUT ID item AS "Number"
WHERE file.name = "Numbers"
FLATTEN numbers AS item
\`\`\`

\`\`\`dataview
LIST WITHOUT ID item
WHERE file.name = "Numbers"
FLATTEN numbers AS item
\`\`\`

\`\`\`dataviewjs
dv.table(['Number'], Array.from({ length: ${String(ITEM_COUNT)} }, (_, index) => [index + 1]));
\`\`\`

\`\`\`dataviewjs
dv.table(['Short'], [[1], [2], [3]]);
\`\`\`
`;

const TABLE_NOTE_CONTENT = `\`\`\`dataview
TABLE WITHOUT ID item AS "Number"
WHERE file.name = "Numbers"
FLATTEN numbers AS item
\`\`\`
`;

// The script writes down how many children its renderer holds, so a view of an earlier run that stayed loaded shows up.
const SCRIPT_NOTE_CONTENT = `\`\`\`dataviewjs
const numbers = Array.from({ length: ${String(ITEM_COUNT)} }, (_, index) => index + 1);
dv.table(['Number'], numbers.map((value) => [value]));
dv.list(numbers);
dv.container.dataset.childCount = String(dv.component._children.length);
\`\`\`
`;

const SCRIPT_QUERY_NOTE_CONTENT = `\`\`\`dataviewjs
dv.execute('TABLE WITHOUT ID item AS "Number" WHERE file.name = "Numbers" FLATTEN numbers AS item');
dv.container.dataset.childCount = String(dv.component._children.length);
\`\`\`
`;

// The first query takes longer to run than the ones after it, so the results are not drawn in the order of the calls.
const SCRIPT_MIXED_NOTE_CONTENT = `\`\`\`dataviewjs
dv.header(2, 'Kept heading');
dv.execute('LIST WITHOUT ID item WHERE file.name = "Numbers" FLATTEN numbers AS item FLATTEN numbers AS other');
dv.paragraph('Kept paragraph');
dv.table(['Short'], [[1], [2], [3]]);
dv.execute('TABLE WITHOUT ID item AS "Number" WHERE file.name = "Numbers" FLATTEN numbers AS item');
dv.execute('TABLE WITHOUT ID item AS "Number" FROM "Numbers" WHERE (');
dv.paragraph('Last paragraph');
\`\`\`
`;

const LONG_SCRIPT_NOTE_CONTENT = `\`\`\`dataviewjs
dv.table(['Number'], Array.from({ length: ${String(LONG_ITEM_COUNT)} }, (_, index) => [index + 1]));
\`\`\`
`;

// Both views share the block's container with the tall element above them, so the top of the block is far from either view.
const SCRIPT_BELOW_OUTPUT_NOTE_CONTENT = `\`\`\`dataviewjs
const numbers = Array.from({ length: ${String(ITEM_COUNT)} }, (_, index) => index + 1);
dv.container.createDiv({ attr: { style: 'height: 3000px' } });
dv.table(['Number'], numbers.map((value) => [value]));
dv.list(numbers);
\`\`\`
`;

const INLINE_NOTE_CONTENT = `Inline: \`$= dv.table(['Number'], Array.from({ length: ${String(ITEM_COUNT)} }, (_, index) => [index + 1]))\`\n`;

const FILLER_LINE_COUNT = 80;
const LONG_NOTE_CONTENT = `${Array.from({ length: FILLER_LINE_COUNT }, (_, index) => `Filler paragraph ${String(index + 1)}.`).join('\n\n')}\n\n${TABLE_NOTE_CONTENT}`;

const BROKEN_NOTE_PATH = 'Broken.md';
const BROKEN_NOTE_CONTENT = `\`\`\`dataview
TABLE WITHOUT ID item AS "Number"
FROM "Numbers" WHERE (
\`\`\`
`;

const PAGER_SELECTOR = ':scope .markdown-reading-view .dataview-pagination-pager';
const SUMMARY_SELECTOR = `${PAGER_SELECTOR} .dataview-pagination-summary`;
const FIRST_CELL_SELECTOR = ':scope .markdown-reading-view .dataview-pagination-content tbody tr td';

beforeAll(async () => {
  await evalInObsidian({
    async callback({ app, itemCount, numbersPath, obsidianModule: { requestUrl }, releaseUrl }): Promise<void> {
      const pluginFolder = `${app.vault.configDir}/plugins/dataview`;
      await app.vault.adapter.mkdir(pluginFolder);
      for (const fileName of ['main.js', 'manifest.json']) {
        const { text } = await requestUrl(`${releaseUrl}/${fileName}`);
        await app.vault.adapter.write(`${pluginFolder}/${fileName}`, text);
      }
      await app.plugins.loadManifests();
      await app.plugins.enablePlugin('dataview');
      // eslint-disable-next-line no-restricted-syntax -- A closure runs inside Obsidian, where no cast helper can be imported, and `Dataview` publishes no plugin type.
      await (app.plugins.getPlugin('dataview') as unknown as DataviewPluginHost).updateSettings({ enableDataviewJs: true, enableInlineDataviewJs: true });
      const numbers = Array.from({ length: itemCount }, (_, index) => `  - ${String(index + 1)}`).join('\n');
      await app.vault.create(numbersPath, `---\nnumbers:\n${numbers}\n---\n`);
    },
    input: { itemCount: ITEM_COUNT, numbersPath: NUMBERS_PATH, releaseUrl: DATAVIEW_RELEASE_URL },
    vaultPath: vaultPath()
  });

  await pollInObsidian({
    // eslint-disable-next-line no-restricted-syntax -- A closure runs inside Obsidian, where no cast helper can be imported, and `Dataview` publishes no plugin type.
    poll: ({ app }) => (app.plugins.getPlugin('dataview') as unknown as DataviewPluginHost | null)?.index.initialized ?? false,
    timeoutInMilliseconds: POLL_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the first Dataview index pass',
    until: (isInitialized) => isInitialized,
    vaultPath: vaultPath()
  });
  await waitUntilIndexed(NUMBERS_PATH);
}, TEST_TIMEOUT_IN_MILLISECONDS);

describe('paging real Dataview views', () => {
  it('pages DQL and dataviewjs results and moves between pages', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote(VIEWS_NOTE_PATH, VIEWS_NOTE_CONTENT);

    const pagerCount = await pollInObsidian({
      input: { summarySelector: SUMMARY_SELECTOR },
      poll: ({ app, summarySelector }) => app.workspace.getMostRecentLeaf()?.view.containerEl.querySelectorAll(summarySelector).length ?? 0,
      timeoutInMilliseconds: POLL_TIMEOUT_IN_MILLISECONDS,
      timeoutMessage: 'three paged views',
      until: (count) => count === PAGED_VIEW_COUNT,
      vaultPath: vaultPath()
    });
    expect(pagerCount).toBe(PAGED_VIEW_COUNT);

    const firstPage = await evalInObsidian({
      callback({ app }): string[] {
        const containerEl = app.workspace.getMostRecentLeaf()?.view.containerEl;
        return [
          String(containerEl?.querySelectorAll(':scope .markdown-reading-view .dataview-pagination-content')[0]?.querySelectorAll(':scope tbody tr').length),
          String(containerEl?.querySelectorAll(':scope .markdown-reading-view .dataview-pagination-content')[1]?.querySelectorAll(':scope li').length),
          containerEl?.querySelector(':scope .markdown-reading-view .dataview-pagination-summary')?.textContent ?? ''
        ];
      },
      vaultPath: vaultPath()
    });
    expect(firstPage).toEqual([String(PAGE_SIZE), String(PAGE_SIZE), `Page 1 of 5, total items: ${String(ITEM_COUNT)}`]);

    await clickNextButton();
    expect(await waitForFirstCell(String(PAGE_SIZE + 1))).toBe(String(PAGE_SIZE + 1));
  });

  it('shows more rows per page when the page size changes, back on page 1', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Page size.md', TABLE_NOTE_CONTENT);
    await waitForSummary(`Page 1 of 5, total items: ${String(ITEM_COUNT)}`);
    await clickNextButton();
    await waitForSummary(`Page 2 of 5, total items: ${String(ITEM_COUNT)}`);

    await chooseNextPageSize();

    expect(await waitForSummary(`Page 1 of 3, total items: ${String(ITEM_COUNT)}`)).toBe(`Page 1 of 3, total items: ${String(ITEM_COUNT)}`);
    const rowCount = await evalInObsidian({
      callback({ app }): number {
        return app.workspace.getMostRecentLeaf()?.view.containerEl.querySelectorAll(':scope .markdown-reading-view .dataview-pagination-content tbody tr').length ?? 0;
      },
      vaultPath: vaultPath()
    });
    expect(rowCount).toBe(LARGER_PAGE_SIZE);
  });

  it('jumps to the page typed into the jump box', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Jump.md', TABLE_NOTE_CONTENT);
    await waitForSummary(`Page 1 of 5, total items: ${String(ITEM_COUNT)}`);

    await evalInObsidian({
      async callback({ app, jumpPage, lib: { clickElement, pressKey }, pagerSelector }): Promise<void> {
        const jumpEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector<HTMLInputElement>(`${pagerSelector} input[type="number"]`);
        if (!jumpEl) {
          throw new Error('No jump box.');
        }
        jumpEl.scrollIntoView({ block: 'center' });
        await clickElement({ element: jumpEl });
        await pressKey({ key: String(jumpPage) });
        await pressKey({ key: 'Enter' });
      },
      input: { jumpPage: JUMP_PAGE, pagerSelector: PAGER_SELECTOR },
      vaultPath: vaultPath()
    });

    expect(await waitForSummary(`Page ${String(JUMP_PAGE)} of 5, total items: ${String(ITEM_COUNT)}`)).toBe(
      `Page ${String(JUMP_PAGE)} of 5, total items: ${String(ITEM_COUNT)}`
    );
    expect(await waitForFirstCell(String((JUMP_PAGE - 1) * PAGE_SIZE + 1))).toBe(String((JUMP_PAGE - 1) * PAGE_SIZE + 1));
  });

  it('draws the pager above and below the page when the controls position is both, and the two stay in step', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await editSettings({ pagerPlacement: 'both' });
    try {
      await openNote('Both.md', TABLE_NOTE_CONTENT);
      const firstSummaries = await waitForSummaries(`Page 1 of 5, total items: ${String(ITEM_COUNT)}`);
      expect(firstSummaries).toEqual({ above: 1, below: 1 });

      await evalInObsidian({
        async callback({ app, lib: { clickElement } }): Promise<void> {
          const pagerEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector(':scope .markdown-reading-view .dataview-pagination-pager-above');
          const buttonEl = [...(pagerEl?.querySelectorAll<HTMLButtonElement>(':scope .dataview-pagination-navigation button') ?? [])].find((el) => el.textContent === 'Next');
          if (!buttonEl) {
            throw new Error('No Next button above the page.');
          }
          buttonEl.scrollIntoView({ block: 'center' });
          await clickElement({ element: buttonEl });
        },
        vaultPath: vaultPath()
      });

      expect(await waitForSummaries(`Page 2 of 5, total items: ${String(ITEM_COUNT)}`)).toEqual({ above: 1, below: 1 });
      expect(await waitForFirstCell(String(PAGE_SIZE + 1))).toBe(String(PAGE_SIZE + 1));
    } finally {
      await editSettings({ pagerPlacement: 'below' });
    }
  });

  it('scrolls the view top into sight after a page change when the setting is on', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await editSettings({ shouldScrollToTopOnPageChange: true });
    try {
      await openNote('Scroll.md', LONG_NOTE_CONTENT);
      // The reading view renders only the sections near the viewport, so the view under the filler appears once the note is scrolled down to it.
      await pollInObsidian({
        input: { summarySelector: SUMMARY_SELECTOR },
        poll: ({ app, summarySelector }) => {
          const containerEl = app.workspace.getMostRecentLeaf()?.view.containerEl;
          const previewEl = containerEl?.querySelector<HTMLElement>(':scope .markdown-reading-view .markdown-preview-view');
          if (previewEl) {
            previewEl.scrollTop = previewEl.scrollHeight;
          }
          return containerEl?.querySelector(summarySelector)?.textContent ?? '';
        },
        timeoutInMilliseconds: POLL_TIMEOUT_IN_MILLISECONDS,
        timeoutMessage: 'the pager under the filler',
        until: (text) => text === `Page 1 of 5, total items: ${String(ITEM_COUNT)}`,
        vaultPath: vaultPath()
      });
      await clickNextButton();
      expect(await waitForFirstCell(String(PAGE_SIZE + 1))).toBe(String(PAGE_SIZE + 1));

      const position = await waitForViewTop();
      expect(position.viewTop).toBeGreaterThanOrEqual(position.visibleTop - 1);
      expect(position.viewTop).toBeLessThan(position.visibleBottom);
      expect(position.scrollTop).toBeGreaterThan(0);
    } finally {
      await editSettings({ shouldScrollToTopOnPageChange: false });
    }
  });

  it('scrolls to the view itself when it stands below other output of its dataviewjs block', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    const firstPageSummary = `Page 1 of 5, total items: ${String(ITEM_COUNT)}`;
    const secondPageSummary = `Page 2 of 5, total items: ${String(ITEM_COUNT)}`;
    await editSettings({ shouldScrollToTopOnPageChange: true });
    try {
      await openNote('Scroll below output.md', SCRIPT_BELOW_OUTPUT_NOTE_CONTENT);
      await waitForAllSummaries([firstPageSummary, firstPageSummary]);

      await clickNextButton(0);
      await waitForAllSummaries([secondPageSummary, firstPageSummary]);
      const tablePosition = await waitForViewTop(0);
      expect(tablePosition.viewTop).toBeGreaterThanOrEqual(tablePosition.visibleTop - 1);
      expect(tablePosition.viewTop).toBeLessThan(tablePosition.visibleBottom);

      await clickNextButton(1);
      await waitForAllSummaries([secondPageSummary, secondPageSummary]);
      const listPosition = await waitForViewTop(1);
      expect(listPosition.viewTop).toBeGreaterThanOrEqual(listPosition.visibleTop - 1);
      expect(listPosition.viewTop).toBeLessThan(listPosition.visibleBottom);
    } finally {
      await editSettings({ shouldScrollToTopOnPageChange: false });
    }
  });

  it('keeps a half-typed page number and its focus when Dataview refreshes the view', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Jump refresh.md', TABLE_NOTE_CONTENT);
    await waitForSummary(`Page 1 of 5, total items: ${String(ITEM_COUNT)}`);
    await evalInObsidian({
      async callback({ app, jumpPage, lib: { clickElement, pressKey }, pagerSelector }): Promise<void> {
        const jumpEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector<HTMLInputElement>(`${pagerSelector} input[type="number"]`);
        if (!jumpEl) {
          throw new Error('No jump box.');
        }
        jumpEl.scrollIntoView({ block: 'center' });
        await clickElement({ element: jumpEl });
        await pressKey({ key: String(jumpPage) });
      },
      input: { jumpPage: JUMP_PAGE, pagerSelector: PAGER_SELECTOR },
      vaultPath: vaultPath()
    });

    await refreshView('Jump refresh trigger.md');

    const jumpValue = await evalInObsidian({
      callback({ app, pagerSelector }): string {
        return app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector<HTMLInputElement>(`${pagerSelector} input[type="number"]`)?.value ?? '';
      },
      input: { pagerSelector: PAGER_SELECTOR },
      vaultPath: vaultPath()
    });
    expect(jumpValue).toBe(String(JUMP_PAGE));

    // Goes to whatever holds the focus, so it jumps only when the box kept it.
    await pressKeyInObsidian('Enter');
    const expectedSummary = `Page ${String(JUMP_PAGE)} of 5, total items: ${String(ITEM_COUNT)}`;
    expect(await waitForSummary(expectedSummary)).toBe(expectedSummary);
  });

  it('keeps an open page size dropdown and its highlighted option when Dataview refreshes the view', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Page size refresh.md', TABLE_NOTE_CONTENT);
    await waitForSummary(`Page 1 of 5, total items: ${String(ITEM_COUNT)}`);
    await evalInObsidian({
      async callback({ app, lib: { clickElement }, pagerSelector }): Promise<void> {
        const selectEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector<HTMLSelectElement>(`${pagerSelector} select`);
        if (!selectEl) {
          throw new Error('No page size dropdown.');
        }
        selectEl.scrollIntoView({ block: 'center' });
        await clickElement({ element: selectEl });
      },
      input: { pagerSelector: PAGER_SELECTOR },
      vaultPath: vaultPath()
    });

    await pressKeyInObsidian('Down');

    await refreshView('Page size refresh trigger.md');

    await pressKeyInObsidian('Enter');
    const expectedSummary = `Page 1 of 3, total items: ${String(ITEM_COUNT)}`;
    expect(await waitForSummary(expectedSummary)).toBe(expectedSummary);
  });

  it('turns a page on every Enter on Next, also after Dataview refreshes the view', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Keyboard.md', TABLE_NOTE_CONTENT);
    await waitForSummary(`Page 1 of 5, total items: ${String(ITEM_COUNT)}`);
    await evalInObsidian({
      callback({ app, pagerSelector }): void {
        const pagerEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector(pagerSelector);
        const buttonEl = [...(pagerEl?.querySelectorAll<HTMLButtonElement>(':scope .dataview-pagination-navigation button') ?? [])].find((el) => el.textContent === 'Next');
        if (!buttonEl) {
          throw new Error('No Next button.');
        }
        buttonEl.focus();
      },
      input: { pagerSelector: PAGER_SELECTOR },
      vaultPath: vaultPath()
    });

    await pressKeyInObsidian('Enter');
    await waitForSummary(`Page 2 of 5, total items: ${String(ITEM_COUNT)}`);
    await pressKeyInObsidian('Enter');
    await waitForSummary(`Page 3 of 5, total items: ${String(ITEM_COUNT)}`);

    await refreshView('Keyboard refresh trigger.md');

    await pressKeyInObsidian('Enter');
    const expectedSummary = `Page 4 of 5, total items: ${String(ITEM_COUNT)}`;
    expect(await waitForSummary(expectedSummary)).toBe(expectedSummary);
  });

  it('keeps the page and the page size of every dataviewjs view when Dataview runs the script again', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Script refresh.md', SCRIPT_NOTE_CONTENT);
    const firstSummary = `Page 1 of 5, total items: ${String(ITEM_COUNT)}`;
    await waitForAllSummaries([firstSummary, firstSummary]);
    const childCount = await getScriptChildCount();

    await chooseNextPageSize();
    await waitForSummary(`Page 1 of 3, total items: ${String(ITEM_COUNT)}`);
    await clickNextButton();
    await waitForSummary(`Page 2 of 3, total items: ${String(ITEM_COUNT)}`);
    await clickNextButton(1);
    const expectedSummaries = [`Page 2 of 3, total items: ${String(ITEM_COUNT)}`, `Page 2 of 5, total items: ${String(ITEM_COUNT)}`];
    await waitForAllSummaries(expectedSummaries);

    await refreshView('Script refresh trigger.md');

    expect(await waitForAllSummaries(expectedSummaries)).toEqual(expectedSummaries);
    expect(await waitForFirstCell(String(LARGER_PAGE_SIZE + 1))).toBe(String(LARGER_PAGE_SIZE + 1));
    expect(await getScriptChildCount()).toBe(childCount);
  });

  it('keeps the page of a query a dataviewjs script executes when Dataview runs the script again', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Script query refresh.md', SCRIPT_QUERY_NOTE_CONTENT);
    await waitForSummary(`Page 1 of 5, total items: ${String(ITEM_COUNT)}`);
    const childCount = await getScriptChildCount();
    await clickNextButton();
    const expectedSummary = `Page 2 of 5, total items: ${String(ITEM_COUNT)}`;
    await waitForSummary(expectedSummary);

    await refreshView('Script query refresh trigger.md');

    expect(await waitForSummary(expectedSummary)).toBe(expectedSummary);
    expect(await getScriptChildCount()).toBe(childCount);
  });

  it('keeps everything a dataviewjs script drew around its queries, in the order of the calls', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Script mixed.md', SCRIPT_MIXED_NOTE_CONTENT);
    const listSummary = `Page 1 of ${String(ITEM_COUNT * ITEM_COUNT / PAGE_SIZE)}, total items: ${String(ITEM_COUNT * ITEM_COUNT)}`;
    await waitForAllSummaries([listSummary, `Page 1 of 5, total items: ${String(ITEM_COUNT)}`]);
    const expectedParts = ['Kept heading', 'list', 'Kept paragraph', 'table', 'table', 'error', 'Last paragraph'];
    expect(await waitForScriptParts(expectedParts)).toEqual(expectedParts);

    // The short table, which has an empty pager, comes between the two paged queries.
    await clickNextButton(2);
    const expectedSummaries = [listSummary, `Page 2 of 5, total items: ${String(ITEM_COUNT)}`];
    await waitForAllSummaries(expectedSummaries);
    await refreshView('Script mixed trigger.md');

    expect(await waitForAllSummaries(expectedSummaries)).toEqual(expectedSummaries);
    expect(await waitForScriptParts(expectedParts)).toEqual(expectedParts);
  });

  it('keeps the page of an inline dataviewjs view when Dataview runs the script again', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Inline refresh.md', INLINE_NOTE_CONTENT);
    await waitForSummary(`Page 1 of 5, total items: ${String(ITEM_COUNT)}`);
    await clickNextButton();
    const expectedSummary = `Page 2 of 5, total items: ${String(ITEM_COUNT)}`;
    await waitForSummary(expectedSummary);

    await refreshView('Inline refresh trigger.md');

    expect(await waitForSummary(expectedSummary)).toBe(expectedSummary);
  });

  it('keeps a half-typed page number and its focus when Dataview runs the script again', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Script jump refresh.md', LONG_SCRIPT_NOTE_CONTENT);
    await waitForSummary(`Page 1 of ${String(LONG_PAGE_COUNT)}, total items: ${String(LONG_ITEM_COUNT)}`);
    await clickPagerControl('input[type="number"]');
    await pressKeyInObsidian('1');

    await refreshView('Script jump refresh trigger.md');

    // The second digit goes to whatever holds the focus, at the caret, so it makes 12 only when the box kept both.
    await pressKeyInObsidian('2');
    await pressKeyInObsidian('Enter');
    const expectedSummary = `Page 12 of ${String(LONG_PAGE_COUNT)}, total items: ${String(LONG_ITEM_COUNT)}`;
    expect(await waitForSummary(expectedSummary)).toBe(expectedSummary);
  });

  it('keeps the focus on an open page size dropdown when Dataview runs the script again', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Script page size refresh.md', SCRIPT_NOTE_CONTENT);
    await waitForSummary(`Page 1 of 5, total items: ${String(ITEM_COUNT)}`);
    await clickPagerControl('select');

    await refreshView('Script page size refresh trigger.md');

    const isFocused = await evalInObsidian({
      callback({ app, pagerSelector }): boolean {
        const selectEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector(`${pagerSelector} select`);
        return !!selectEl && selectEl.ownerDocument.activeElement === selectEl;
      },
      input: { pagerSelector: PAGER_SELECTOR },
      vaultPath: vaultPath()
    });
    expect(isFocused).toBe(true);
  });

  it('turns a page on Enter on Next, also after Dataview runs the script again', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Script keyboard.md', SCRIPT_QUERY_NOTE_CONTENT);
    await waitForSummary(`Page 1 of 5, total items: ${String(ITEM_COUNT)}`);
    await clickNextButton();
    await waitForSummary(`Page 2 of 5, total items: ${String(ITEM_COUNT)}`);

    await refreshView('Script keyboard trigger.md');

    await pressKeyInObsidian('Enter');
    const expectedSummary = `Page 3 of 5, total items: ${String(ITEM_COUNT)}`;
    expect(await waitForSummary(expectedSummary)).toBe(expectedSummary);
  });

  it('turns a page on Enter on Next, also after Dataview runs an inline script again', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Inline keyboard.md', INLINE_NOTE_CONTENT);
    await waitForSummary(`Page 1 of 5, total items: ${String(ITEM_COUNT)}`);
    await clickNextButton();
    await waitForSummary(`Page 2 of 5, total items: ${String(ITEM_COUNT)}`);

    await refreshView('Inline keyboard trigger.md');

    await pressKeyInObsidian('Enter');
    const expectedSummary = `Page 3 of 5, total items: ${String(ITEM_COUNT)}`;
    expect(await waitForSummary(expectedSummary)).toBe(expectedSummary);
  });

  it('runs the query again when the vault changes, keeping the current page', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote('Refresh.md', TABLE_NOTE_CONTENT);
    await waitForSummary(`Page 1 of 5, total items: ${String(ITEM_COUNT)}`);
    await clickNextButton();
    await waitForSummary(`Page 2 of 5, total items: ${String(ITEM_COUNT)}`);

    await evalInObsidian({
      async callback({ addedItemCount, app, itemCount, numbersPath }): Promise<void> {
        const numbersFile = app.vault.getFileByPath(numbersPath);
        if (!numbersFile) {
          throw new Error(`No ${numbersPath}.`);
        }
        const numbers = Array.from({ length: itemCount + addedItemCount }, (_, index) => `  - ${String(index + 1)}`).join('\n');
        await app.vault.modify(numbersFile, `---\nnumbers:\n${numbers}\n---\n`);
      },
      input: { addedItemCount: ADDED_ITEM_COUNT, itemCount: ITEM_COUNT, numbersPath: NUMBERS_PATH },
      vaultPath: vaultPath()
    });

    const expectedSummary = `Page 2 of 6, total items: ${String(ITEM_COUNT + ADDED_ITEM_COUNT)}`;
    expect(await waitForSummary(expectedSummary)).toBe(expectedSummary);
    expect(await waitForFirstCell(String(PAGE_SIZE + 1))).toBe(String(PAGE_SIZE + 1));
  });

  it('leaves a query that fails to Dataview, which shows its own error', { timeout: TEST_TIMEOUT_IN_MILLISECONDS }, async () => {
    await openNote(BROKEN_NOTE_PATH, BROKEN_NOTE_CONTENT);

    const errorText = await pollInObsidian({
      poll: ({ app }) => app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector(':scope .markdown-reading-view .dataview-error')?.textContent ?? '',
      timeoutInMilliseconds: POLL_TIMEOUT_IN_MILLISECONDS,
      timeoutMessage: 'the Dataview error',
      until: (text) => text !== '',
      vaultPath: vaultPath()
    });
    expect(errorText).toContain('Dataview');

    const pagerCount = await evalInObsidian({
      callback({ app, pagerSelector }): number {
        return app.workspace.getMostRecentLeaf()?.view.containerEl.querySelectorAll(pagerSelector).length ?? 0;
      },
      input: { pagerSelector: PAGER_SELECTOR },
      vaultPath: vaultPath()
    });
    expect(pagerCount).toBe(0);
  });
});

/**
 * Opens the first pager's page size dropdown and picks the option after the current one, as a keyboard user does.
 */
async function chooseNextPageSize(): Promise<void> {
  await evalInObsidian({
    async callback({ app, lib: { clickElement, pressKey }, pagerSelector }): Promise<void> {
      const selectEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector<HTMLSelectElement>(`${pagerSelector} select`);
      if (!selectEl) {
        throw new Error('No page size dropdown.');
      }
      selectEl.scrollIntoView({ block: 'center' });
      await clickElement({ element: selectEl });
      await pressKey({ key: 'Down' });
      await pressKey({ key: 'Enter' });
    },
    input: { pagerSelector: PAGER_SELECTOR },
    vaultPath: vaultPath()
  });
}

/**
 * Clicks a pager's Next button, the way a user does.
 *
 * @param pagerIndex - Which pager on screen, counted from 0.
 */
async function clickNextButton(pagerIndex = 0): Promise<void> {
  await evalInObsidian({
    async callback({ app, index, lib: { clickElement }, pagerSelector }): Promise<void> {
      const pagerEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelectorAll(pagerSelector)[index];
      const buttonEl = [...(pagerEl?.querySelectorAll<HTMLButtonElement>(':scope .dataview-pagination-navigation button') ?? [])].find((el) => el.textContent === 'Next');
      if (!buttonEl) {
        throw new Error('No Next button.');
      }
      buttonEl.scrollIntoView({ block: 'center' });
      await clickElement({ element: buttonEl });
    },
    input: { index: pagerIndex, pagerSelector: PAGER_SELECTOR },
    vaultPath: vaultPath()
  });
}

/**
 * Clicks a control of the first pager, which gives it the focus.
 *
 * @param controlSelector - The selector of the control within the pager.
 */
async function clickPagerControl(controlSelector: string): Promise<void> {
  await evalInObsidian({
    async callback({ app, lib: { clickElement }, selector }): Promise<void> {
      const controlEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector<HTMLElement>(selector);
      if (!controlEl) {
        throw new Error(`No ${selector}.`);
      }
      controlEl.scrollIntoView({ block: 'center' });
      await clickElement({ element: controlEl });
    },
    input: { selector: `${PAGER_SELECTOR} ${controlSelector}` },
    vaultPath: vaultPath()
  });
}

/**
 * Changes settings through the plugin's own settings component, as the settings tab does.
 *
 * @param values - The settings to change, by key.
 */
async function editSettings(values: Record<string, boolean | string>): Promise<void> {
  await evalInObsidian({
    async callback({ app, newValues }): Promise<void> {
      // eslint-disable-next-line no-restricted-syntax -- A closure runs inside Obsidian, where no cast helper can be imported.
      const plugin = app.plugins.getPlugin('dataview-pagination') as unknown as DataviewPaginationPluginHost | null;
      if (!plugin) {
        throw new Error('Dataview Pagination is not loaded.');
      }
      await plugin.pluginSettingsComponent.editAndSave((settings) => {
        Object.assign(settings, newValues);
      });
    },
    input: { newValues: values },
    vaultPath: vaultPath()
  });
}

/**
 * Reads how many children the renderer of the note's `dataviewjs` block held at the end of the script's last run.
 *
 * @returns The number, as the script wrote it down.
 */
async function getScriptChildCount(): Promise<string> {
  return evalInObsidian({
    callback({ app }): string {
      return app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector<HTMLElement>(':scope .markdown-reading-view [data-child-count]')?.dataset['childCount'] ?? '';
    },
    vaultPath: vaultPath()
  });
}

/**
 * Creates a note and, once `Dataview` has indexed it, opens it in reading view.
 *
 * @param notePath - The note path.
 * @param noteContent - The note content.
 */
async function openNote(notePath: string, noteContent: string): Promise<void> {
  await evalInObsidian({
    async callback({ app, content, path }): Promise<void> {
      await app.vault.create(path, content);
    },
    input: { content: noteContent, path: notePath },
    vaultPath: vaultPath()
  });
  await waitUntilIndexed(notePath);
  await evalInObsidian({
    async callback({ app, path }): Promise<void> {
      const note = app.vault.getFileByPath(path);
      if (!note) {
        throw new Error(`No ${path}.`);
      }
      await app.workspace.getLeaf(false).openFile(note, { state: { mode: 'preview' } });
    },
    input: { path: notePath },
    vaultPath: vaultPath()
  });
}

/**
 * Presses a key, which goes to whatever holds the focus.
 *
 * @param key - The key.
 */
async function pressKeyInObsidian(key: string): Promise<void> {
  await evalInObsidian({
    async callback({ keyToPress, lib: { pressKey } }): Promise<void> {
      await pressKey({ key: keyToPress });
    },
    input: { keyToPress: key },
    vaultPath: vaultPath()
  });
}

/**
 * Creates a note the open view does not show, and waits until `Dataview` has drawn the view again because of it.
 *
 * @param triggerNotePath - The path of the note to create.
 */
async function refreshView(triggerNotePath: string): Promise<void> {
  await evalInObsidian({
    async callback({ app, firstCellSelector, path }): Promise<void> {
      const cellEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector(firstCellSelector);
      if (!cellEl) {
        throw new Error('No first cell.');
      }
      cellEl.classList.add('is-before-refresh');
      await app.vault.create(path, '');
    },
    input: { firstCellSelector: FIRST_CELL_SELECTOR, path: triggerNotePath },
    vaultPath: vaultPath()
  });
  await pollInObsidian({
    input: { firstCellSelector: FIRST_CELL_SELECTOR },
    poll: ({ app, firstCellSelector }) => app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector(firstCellSelector)?.classList.contains('is-before-refresh') === false,
    timeoutInMilliseconds: POLL_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'Dataview to draw the view again',
    until: (isRedrawn) => isRedrawn,
    vaultPath: vaultPath()
  });
}

function vaultPath(): string {
  return getTemporaryVault().path;
}

async function waitForAllSummaries(expectedSummaries: string[]): Promise<string[]> {
  return pollInObsidian({
    input: { summarySelector: SUMMARY_SELECTOR },
    poll: ({ app, summarySelector }) => [...(app.workspace.getMostRecentLeaf()?.view.containerEl.querySelectorAll(summarySelector) ?? [])].map((el) => el.textContent),
    timeoutInMilliseconds: POLL_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: `the pagers to read ${expectedSummaries.join(' | ')}`,
    until: (summaries) => summaries.join('\n') === expectedSummaries.join('\n'),
    vaultPath: vaultPath()
  });
}

async function waitForFirstCell(expectedText: string): Promise<string> {
  return pollInObsidian({
    input: { firstCellSelector: FIRST_CELL_SELECTOR },
    poll: ({ app, firstCellSelector }) => app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector(firstCellSelector)?.textContent.trim() ?? '',
    timeoutInMilliseconds: POLL_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: `the first cell to read ${expectedText}`,
    until: (text) => text === expectedText,
    vaultPath: vaultPath()
  });
}

/**
 * Waits until the open `dataviewjs` block shows the given parts from top to bottom.
 *
 * @param expectedParts - The text of each heading and paragraph, and `list`, `table` or `error` for each result.
 * @returns The parts shown.
 */
async function waitForScriptParts(expectedParts: string[]): Promise<string[]> {
  return pollInObsidian({
    poll: ({ app }) => {
      const blockEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector(':scope .markdown-reading-view .block-language-dataviewjs');
      return [...(blockEl?.querySelectorAll(':scope h2, :scope p, :scope ul.dataview, :scope table, :scope .dataview-error') ?? [])].map((el) => {
        if (el.matches('.dataview-error')) {
          return 'error';
        }
        if (el.matches('ul')) {
          return 'list';
        }
        return el.matches('table') ? 'table' : el.textContent.trim();
      });
    },
    timeoutInMilliseconds: POLL_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: `the block to show ${expectedParts.join(' | ')}`,
    until: (parts) => parts.join('\n') === expectedParts.join('\n'),
    vaultPath: vaultPath()
  });
}

async function waitForSummaries(expectedSummary: string): Promise<PagerCounts> {
  return pollInObsidian({
    input: { expected: expectedSummary },
    poll: ({ app, expected }) => {
      const readingViewEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector(':scope .markdown-reading-view');
      function count(placement: string): number {
        return [...(readingViewEl?.querySelectorAll(`:scope .dataview-pagination-pager-${placement} .dataview-pagination-summary`) ?? [])].filter((el) => el.textContent === expected).length;
      }
      return { above: count('above'), below: count('below') };
    },
    timeoutInMilliseconds: POLL_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: `both pagers to read ${expectedSummary}`,
    until: (counts) => counts.above === 1 && counts.below === 1,
    vaultPath: vaultPath()
  });
}

async function waitForSummary(expectedSummary: string): Promise<string> {
  return pollInObsidian({
    input: { summarySelector: SUMMARY_SELECTOR },
    poll: ({ app, summarySelector }) => app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector(summarySelector)?.textContent ?? '',
    timeoutInMilliseconds: POLL_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: `the pager to read ${expectedSummary}`,
    until: (text) => text === expectedSummary,
    vaultPath: vaultPath()
  });
}

/**
 * Waits until the top of a view is in sight in the reading view.
 *
 * @param viewIndex - Which paged view of the note, counted from 0.
 * @returns Where the top of the view is, and what part of the note is visible.
 */
async function waitForViewTop(viewIndex = 0): Promise<ViewTopPosition> {
  return pollInObsidian({
    input: { index: viewIndex },
    poll: ({ app, index }): ViewTopPosition => {
      const readingViewEl = app.workspace.getMostRecentLeaf()?.view.containerEl.querySelector<HTMLElement>(':scope .markdown-reading-view .markdown-preview-view');
      const contentEl = readingViewEl?.querySelectorAll(':scope .dataview-pagination-content')[index];
      const visibleRect = readingViewEl?.getBoundingClientRect();
      return {
        scrollTop: readingViewEl?.scrollTop ?? 0,
        viewTop: contentEl?.getBoundingClientRect().top ?? NaN,
        visibleBottom: visibleRect?.bottom ?? 0,
        visibleTop: visibleRect?.top ?? 0
      };
    },
    timeoutInMilliseconds: POLL_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the view top to scroll into sight',
    until: ({ viewTop, visibleBottom, visibleTop }) => viewTop >= visibleTop - 1 && viewTop < visibleBottom,
    vaultPath: vaultPath()
  });
}

/**
 * Waits until `Dataview` has indexed a note. A view opened before that is drawn again once the index catches up, which
 * takes its rows, and sometimes its page number buttons, out of the document, possibly between finding one and clicking it.
 *
 * @param notePath - The note path.
 */
async function waitUntilIndexed(notePath: string): Promise<void> {
  await pollInObsidian({
    input: { path: notePath },
    // eslint-disable-next-line no-restricted-syntax -- A closure runs inside Obsidian, where no cast helper can be imported, and `Dataview` publishes no plugin type.
    poll: ({ app, path }) => (app.plugins.getPlugin('dataview') as unknown as DataviewPluginHost | null)?.index.pages.has(path) ?? false,
    timeoutInMilliseconds: POLL_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: `Dataview to index ${notePath}`,
    until: (isIndexed) => isIndexed,
    vaultPath: vaultPath()
  });
}
