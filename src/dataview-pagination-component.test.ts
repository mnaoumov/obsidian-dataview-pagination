import type {
  Component as ObsidianComponent,
  Plugin as ObsidianPlugin
} from 'obsidian';

import {
  noop,
  noopAsync
} from '@mnaoumov/typescript-lib/function';
import { waitForAllAsyncOperations } from '@mnaoumov/typescript-test-toolkit/async-operation-tracking';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  Component,
  MarkdownRenderChild
} from 'obsidian';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { DataviewApi } from './dataview-api.ts';

import { DataviewPaginationComponent } from './dataview-pagination-component.ts';
import { PluginSettings } from './plugin-settings.ts';

const ITEM_COUNT = 60;
const PAGE_SIZE = 25;
const FILE_PATH = 'Note.md';
const ORIGINAL_OUTPUT = 'Original renderer output';

interface DataviewPluginHost extends ObsidianPlugin {
  readonly api: DataviewApi;
}

type DataviewResult = Awaited<ReturnType<DataviewApi['query']>>;

interface ExecuteCall {
  readonly containerEl: HTMLElement;
  readonly filePath: string;
  readonly source: string;
}

interface Harness {
  readonly api: FakeDataviewApi;
  readonly app: DataviewApi['app'];
  readonly component: DataviewPaginationComponent;
  readonly setPluginApi: (api: DataviewApi) => void;
  readonly settings: PluginSettings;
}

interface ListCall {
  readonly containerEl: HTMLElement;
  readonly filePath: string;
  readonly values: unknown;
}

/**
 * A `dataviewjs` block, whose script `Dataview` runs again on every refresh.
 */
interface ScriptBlock {
  readonly containerEl: HTMLElement;
  readonly owner: FakeScriptRenderer;
  readonly run: (script: () => Promise<void>) => Promise<void>;
}

interface TableCall {
  readonly containerEl: HTMLElement;
  readonly filePath: string;
  readonly headers: string[];
  readonly values: unknown;
}

/**
 * Stands in for the plugin API: each renderer records what it was asked to draw, which is what the patches change.
 */
class FakeDataviewApi implements DataviewApi {
  /**
   * What drawing a table waits for.
   */
  public drawing = noopAsync();
  public readonly executeCalls: ExecuteCall[] = [];
  public readonly index = { revision: 1 };
  public readonly listCalls: ListCall[] = [];
  public result: DataviewResult = { successful: false };
  public readonly settings = { refreshEnabled: true };
  public readonly tableCalls: TableCall[] = [];

  public constructor(public readonly app: DataviewApi['app']) {}

  public execute(source: string, containerEl: HTMLElement, component: ObsidianComponent, filePath: string): Promise<void> {
    expect(component).toBeInstanceOf(Component);
    this.executeCalls.push({ containerEl, filePath, source });
    containerEl.setText(ORIGINAL_OUTPUT);
    return noopAsync();
  }

  public list(values: unknown, containerEl: HTMLElement, component: ObsidianComponent, filePath: string): Promise<void> {
    expect(component).toBeInstanceOf(Component);
    this.listCalls.push({ containerEl, filePath, values });
    return noopAsync();
  }

  /**
   * Present only because the obsidian-lib adapter verifies the API by its `page`, `pages` and `query` members.
   *
   * @returns Nothing.
   */
  public page(): null {
    return null;
  }

  /**
   * Present only because the obsidian-lib adapter verifies the API by its `page`, `pages` and `query` members.
   *
   * @returns No pages.
   */
  public pages(): unknown[] {
    return [];
  }

  public query(): Promise<DataviewResult> {
    return Promise.resolve(this.result);
  }

  public table(headers: string[], values: unknown, containerEl: HTMLElement, component: ObsidianComponent, filePath: string): Promise<void> {
    expect(component).toBeInstanceOf(Component);
    this.tableCalls.push({ containerEl, filePath, headers, values });
    return this.drawing;
  }
}

/**
 * Stands in for `Dataview`'s renderer of an inline `$=` query: it draws outside the document, and replaces the earlier
 * output when the script has ended.
 */
class FakeInlineScriptRenderer extends MarkdownRenderChild {
  public script: (containerEl: HTMLElement) => Promise<void> = noopAsync;
  private targetEl = this.containerEl.createSpan();

  public async render(): Promise<void> {
    const newTargetEl = createSpan();
    await this.script(newTargetEl);
    this.targetEl.replaceWith(newTargetEl);
    this.targetEl = newTargetEl;
  }
}

/**
 * Stands in for `Dataview`'s renderer of a `dataviewjs` block: every `render` empties the block and runs the script.
 */
class FakeScriptRenderer extends MarkdownRenderChild {
  public script: () => Promise<void> = noopAsync;

  public async render(): Promise<void> {
    this.containerEl.empty();
    await this.script();
  }
}

const loadedComponents: ObsidianComponent[] = [];

afterEach(() => {
  activeDocument.body.empty();
  for (const component of loadedComponents.splice(0)) {
    component.unload();
  }
});

describe('DataviewPaginationComponent', () => {
  it('pages api.table, passing the original renderer one page of rows at a time', async () => {
    const { api } = createHarness();
    const containerEl = createDiv();

    await api.table(['Number'], rows(), containerEl, createOwner(), FILE_PATH);

    expect(api.tableCalls).toHaveLength(1);
    expect(api.tableCalls[0]?.headers).toEqual(['Number']);
    expect(api.tableCalls[0]?.filePath).toBe(FILE_PATH);
    expect(api.tableCalls[0]?.values).toEqual(rows().slice(0, PAGE_SIZE));
    expect(getSummary(containerEl)).toBe('Page 1 of 3, total items: 60');
  });

  it('pages api.list, accepting any iterable such as a DataArray', async () => {
    const { api } = createHarness();
    const containerEl = createDiv();

    await api.list(new Set(numbers()), containerEl, createOwner(), FILE_PATH);

    expect(api.listCalls).toHaveLength(1);
    expect(api.listCalls[0]?.filePath).toBe(FILE_PATH);
    expect(api.listCalls[0]?.values).toEqual(numbers().slice(0, PAGE_SIZE));
    expect(getSummary(containerEl)).toBe('Page 1 of 3, total items: 60');
  });

  it('passes values that are not iterable straight to the original renderer', async () => {
    const { api } = createHarness();
    const containerEl = createDiv();

    await api.table(['Number'], null, containerEl, createOwner(), FILE_PATH);
    await api.list(42, containerEl, createOwner(), FILE_PATH);

    expect(api.tableCalls[0]?.values).toBeNull();
    expect(api.listCalls[0]?.values).toBe(42);
    expect(containerEl.querySelector(':scope .dataview-pagination-pager')).toBeNull();
  });

  it('passes everything straight to the original renderer while pagination is turned off', async () => {
    const { api, settings } = createHarness();
    settings.isPaginationEnabled = false;
    const containerEl = createDiv();

    await api.table(['Number'], rows(), containerEl, createOwner(), FILE_PATH);
    await api.execute('TABLE x', containerEl, createOwner(), FILE_PATH);

    expect(api.tableCalls[0]?.values).toEqual(rows());
    expect(api.executeCalls).toEqual([{ containerEl, filePath: FILE_PATH, source: 'TABLE x' }]);
    expect(containerEl.querySelector(':scope .dataview-pagination-pager')).toBeNull();
  });

  it('runs a TABLE query through the paged view, drawing each page with the original table renderer without paging it again', async () => {
    const { api } = createHarness();
    api.result = { successful: true, value: { headers: ['Number'], type: 'table', values: rows() } };
    const containerEl = createDiv();

    await api.execute('  table WITHOUT ID x', containerEl, createOwner(), FILE_PATH);
    await waitForAllAsyncOperations();

    expect(api.executeCalls).toHaveLength(0);
    expect(api.tableCalls).toHaveLength(1);
    expect(api.tableCalls[0]?.filePath).toBe(FILE_PATH);
    expect(api.tableCalls[0]?.values).toEqual(rows().slice(0, PAGE_SIZE));
    expect(containerEl.querySelectorAll(':scope .dataview-pagination-pager')).toHaveLength(1);
    expect(getSummary(containerEl)).toBe('Page 1 of 3, total items: 60');
  });

  it('runs a LIST query through the paged view with the original list renderer', async () => {
    const { api } = createHarness();
    api.result = { successful: true, value: { type: 'list', values: numbers() } };
    const containerEl = createDiv();

    await api.execute('LIST x', containerEl, createOwner(), FILE_PATH);
    await waitForAllAsyncOperations();

    expect(api.listCalls[0]?.values).toEqual(numbers().slice(0, PAGE_SIZE));
    expect(containerEl.querySelectorAll(':scope .dataview-pagination-pager')).toHaveLength(1);
  });

  it('draws a pager above and below the page when the controls position setting is both', async () => {
    const { api, settings } = createHarness();
    settings.pagerPlacement = 'both';
    api.result = { successful: true, value: { type: 'list', values: numbers() } };
    const tableEl = createDiv();
    const queryEl = createDiv();

    await api.table(['Number'], rows(), tableEl, createOwner(), FILE_PATH);
    await api.execute('LIST x', queryEl, createOwner(), FILE_PATH);
    await waitForAllAsyncOperations();

    for (const containerEl of [tableEl, queryEl]) {
      expect(containerEl.querySelectorAll(':scope .dataview-pagination-pager-above .dataview-pagination-summary')).toHaveLength(1);
      expect(containerEl.querySelectorAll(':scope .dataview-pagination-pager-below .dataview-pagination-summary')).toHaveLength(1);
    }
  });

  it('shows the original output for a query that fails', async () => {
    const { api } = createHarness();
    api.result = { successful: false };
    const containerEl = createDiv();

    await api.execute('TABLE broken(', containerEl, createOwner(), FILE_PATH);
    await waitForAllAsyncOperations();

    expect(api.executeCalls).toEqual([{ containerEl: containerEl.firstElementChild, filePath: FILE_PATH, source: 'TABLE broken(' }]);
    expect(containerEl.textContent).toBe(ORIGINAL_OUTPUT);
  });

  it('keeps the page and the page size of each view in a dataviewjs block when its script runs again, and unloads the earlier views', async () => {
    const { api, settings } = createHarness();
    settings.pageSizes = '25, 10';
    const { containerEl, owner, run } = createScriptBlock();
    async function script(): Promise<void> {
      await api.table(['Number'], rows(), containerEl, owner, FILE_PATH);
      await api.list(numbers(), containerEl, owner, FILE_PATH);
      await api.table(['Number'], rows(), containerEl, owner, FILE_PATH);
    }
    await run(script);
    const selectEl = containerEl.querySelector<HTMLSelectElement>(':scope select');
    if (!selectEl) {
      throw new Error('No page size dropdown.');
    }
    selectEl.value = '10';
    selectEl.trigger('change');
    await waitForAllAsyncOperations();
    await clickNext(containerEl, 0);
    await clickNext(containerEl, 1);
    await clickNext(containerEl, 2);
    await clickNext(containerEl, 2);
    const summaries = ['Page 2 of 6, total items: 60', 'Page 2 of 3, total items: 60', 'Page 3 of 3, total items: 60'];
    expect(getSummaries(containerEl)).toEqual(summaries);
    const earlierViews = [...owner._children];

    await run(script);

    expect(getSummaries(containerEl)).toEqual(summaries);
    expect(earlierViews.map((view) => view._loaded)).toEqual([false, false, false]);
    expect(owner._children).toHaveLength(earlierViews.length);
  });

  it('keeps the page of a query a dataviewjs script executes, and stops the earlier run of it', async () => {
    const { api } = createHarness();
    api.result = { successful: true, value: { headers: ['Number'], type: 'table', values: rows() } };
    const { containerEl, owner, run } = createScriptBlock();
    function script(): Promise<void> {
      return api.execute('TABLE x', containerEl, owner, FILE_PATH);
    }
    await run(script);
    await clickNext(containerEl, 0);

    await run(script);

    expect(getSummaries(containerEl)).toEqual(['Page 2 of 3, total items: 60']);
    expect(owner._children).toHaveLength(1);
  });

  it('keeps what a dataviewjs script drew around its queries, in the order of the calls', async () => {
    const { api } = createHarness();
    const { containerEl, owner, run } = createScriptBlock();
    api.result = { successful: false };
    let endListQuery: () => void = noop;
    // The first query ends after the second one.
    vi.spyOn(api, 'query').mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        endListQuery = resolve;
      });
      return { successful: true, value: { type: 'list', values: numbers() } };
    });

    await run(async () => {
      containerEl.createEl('h2', { text: 'Heading' });
      await api.execute('LIST x', containerEl, owner, FILE_PATH);
      containerEl.createEl('p', { text: 'Paragraph' });
      await api.execute('TABLE broken(', containerEl, owner, FILE_PATH);
      endListQuery();
    });

    const [headingEl, listEl, paragraphEl, errorEl, ...otherEls] = containerEl.children;
    expect(headingEl?.textContent).toBe('Heading');
    expect(listEl?.querySelectorAll(':scope .dataview-pagination-pager')).toHaveLength(1);
    expect(paragraphEl?.textContent).toBe('Paragraph');
    expect(errorEl?.textContent).toBe(ORIGINAL_OUTPUT);
    expect(otherEls).toHaveLength(0);
  });

  it('counts tables and lists apart, and keeps the page of a view that is missing from one run', async () => {
    const { api } = createHarness();
    const { containerEl, owner, run } = createScriptBlock();
    function drawList(): Promise<void> {
      return api.list(numbers(), containerEl, owner, FILE_PATH);
    }
    function drawTable(): Promise<void> {
      return api.table(['Number'], rows(), containerEl, owner, FILE_PATH);
    }
    await run(drawTable);
    await clickNext(containerEl, 0);

    await run(async () => {
      await drawList();
      await drawTable();
    });
    expect(getSummaries(containerEl)).toEqual(['Page 1 of 3, total items: 60', 'Page 2 of 3, total items: 60']);

    await run(drawList);
    await run(async () => {
      await drawTable();
      await drawTable();
    });
    expect(getSummaries(containerEl)).toEqual(['Page 2 of 3, total items: 60', 'Page 1 of 3, total items: 60']);
  });

  it('keeps the focus and the typed page number of a view when its script runs again', async () => {
    const { api } = createHarness();
    const { containerEl, owner, run } = createScriptBlock();
    activeDocument.body.append(containerEl);
    async function script(): Promise<void> {
      await api.table(['Number'], rows(), containerEl, owner, FILE_PATH);
      await api.list(numbers(), containerEl, owner, FILE_PATH);
    }
    await run(script);
    const jumpEl = getJumpInput(containerEl, 1);
    jumpEl.focus();
    jumpEl.value = '2';

    await run(script);

    const newJumpEl = getJumpInput(containerEl, 1);
    expect(newJumpEl).not.toBe(jumpEl);
    expect(activeDocument.activeElement).toBe(newJumpEl);
    expect(newJumpEl.value).toBe('2');
    expect(getJumpInput(containerEl, 0).value).toBe('');
  });

  it('keeps the focus and the typed page number of an inline view, which is put into the document after it is drawn', async () => {
    const { api } = createHarness();
    const containerEl = activeDocument.body.createDiv();
    const owner = new FakeInlineScriptRenderer(containerEl);
    owner.load();
    loadedComponents.push(owner);
    owner.script = (targetEl): Promise<void> => api.table(['Number'], rows(), targetEl, owner, FILE_PATH);
    await owner.render();
    const jumpEl = getJumpInput(containerEl, 0);
    jumpEl.focus();
    jumpEl.value = '2';

    await owner.render();

    const newJumpEl = getJumpInput(containerEl, 0);
    expect(newJumpEl).not.toBe(jumpEl);
    expect(activeDocument.activeElement).toBe(newJumpEl);
    expect(newJumpEl.value).toBe('2');
  });

  it('keeps the focus and the typed page number when a run is overtaken before it draws the view', async () => {
    const { api } = createHarness();
    const { containerEl, owner, run } = createScriptBlock();
    activeDocument.body.append(containerEl);
    function script(): Promise<void> {
      return api.table(['Number'], rows(), containerEl, owner, FILE_PATH);
    }
    await run(script);
    await run(script);
    getJumpInput(containerEl, 0).focus();
    getJumpInput(containerEl, 0).value = '2';

    let endOvertakenRun: (() => void) | undefined;
    owner.script = (): Promise<void> =>
      new Promise((resolve) => {
        endOvertakenRun = resolve;
      });
    const overtakenRun = owner.render();
    await run(script);
    endOvertakenRun?.();
    await overtakenRun;

    expect(activeDocument.activeElement).toBe(getJumpInput(containerEl, 0));
    expect(getJumpInput(containerEl, 0).value).toBe('2');
  });

  it('keeps the focus and the typed page number of a view that is drawn after its script ended', async () => {
    const { api } = createHarness();
    const { containerEl, owner, run } = createScriptBlock();
    activeDocument.body.append(containerEl);
    let drawn = noopAsync();
    function script(): Promise<void> {
      drawn = api.table(['Number'], rows(), containerEl, owner, FILE_PATH);
      return noopAsync();
    }
    await run(script);
    getJumpInput(containerEl, 0).focus();
    getJumpInput(containerEl, 0).value = '2';

    let endDrawing: (() => void) | undefined;
    api.drawing = new Promise((resolve) => {
      endDrawing = resolve;
    });
    await run(script);
    expect(getSummaries(containerEl)).toEqual([]);
    endDrawing?.();
    await drawn;

    expect(activeDocument.activeElement).toBe(getJumpInput(containerEl, 0));
    expect(getJumpInput(containerEl, 0).value).toBe('2');
  });

  it('does not bring the focus back to a view that is missing from one run', async () => {
    const { api } = createHarness();
    const { containerEl, owner, run } = createScriptBlock();
    activeDocument.body.append(containerEl);
    function script(): Promise<void> {
      return api.table(['Number'], rows(), containerEl, owner, FILE_PATH);
    }
    await run(script);
    getJumpInput(containerEl, 0).focus();

    await run(noopAsync);
    await run(script);

    expect(getSummary(containerEl)).toBe('Page 1 of 3, total items: 60');
    expect(activeDocument.activeElement).toBe(activeDocument.body);
  });

  it('does not bring the focus back after a run whose query failed', async () => {
    const { api } = createHarness();
    const goodResult: DataviewResult = { successful: true, value: { headers: ['Number'], type: 'table', values: rows() } };
    const { containerEl, owner, run } = createScriptBlock();
    activeDocument.body.append(containerEl);
    function script(): Promise<void> {
      return api.execute('TABLE x', containerEl, owner, FILE_PATH);
    }
    api.result = goodResult;
    await run(script);
    getJumpInput(containerEl, 0).focus();
    await run(script);
    expect(activeDocument.activeElement).toBe(getJumpInput(containerEl, 0));

    api.result = { successful: false };
    await run(script);
    api.result = goodResult;
    await run(script);

    expect(getSummary(containerEl)).toBe('Page 1 of 3, total items: 60');
    expect(activeDocument.activeElement).toBe(activeDocument.body);
  });

  it('keeps the page through a run whose query failed, and stops the failed one', async () => {
    const { api } = createHarness();
    const goodResult: DataviewResult = { successful: true, value: { headers: ['Number'], type: 'table', values: rows() } };
    const { containerEl, owner, run } = createScriptBlock();
    function script(): Promise<void> {
      return api.execute('TABLE x', containerEl, owner, FILE_PATH);
    }
    api.result = goodResult;
    await run(script);
    await clickNext(containerEl, 0);

    api.result = { successful: false };
    await run(script);
    expect(containerEl.textContent).toBe(ORIGINAL_OUTPUT);

    api.result = goodResult;
    await run(script);
    expect(getSummaries(containerEl)).toEqual(['Page 2 of 3, total items: 60']);
    expect(owner._children).toHaveLength(1);
  });

  it('tells views apart when the script moves one into an element of its own', async () => {
    const { api } = createHarness();
    const { containerEl, owner, run } = createScriptBlock();
    async function script(): Promise<void> {
      await api.table(['Number'], rows(), containerEl, owner, FILE_PATH);
      const wrapperEl = createDiv();
      wrapperEl.append(...containerEl.children);
      await api.table(['Number'], rows(), containerEl, owner, FILE_PATH);
      containerEl.prepend(wrapperEl);
    }
    await run(script);
    await clickNext(containerEl, 1);
    const summaries = ['Page 1 of 3, total items: 60', 'Page 2 of 3, total items: 60'];
    expect(getSummaries(containerEl)).toEqual(summaries);

    await run(script);

    expect(getSummaries(containerEl)).toEqual(summaries);
    expect(owner._children).toHaveLength(2);
  });

  it('starts on page 1 when a view is drawn after the script ended, such as for another filter', async () => {
    const { api } = createHarness();
    const { containerEl, owner, run } = createScriptBlock();
    function draw(): Promise<void> {
      return api.table(['Number'], rows(), containerEl, owner, FILE_PATH);
    }
    async function drawTwice(): Promise<void> {
      await draw();
      await draw();
    }
    await run(drawTwice);
    await clickNext(containerEl, 1);
    await run(draw);

    containerEl.empty();
    await draw();

    expect(getSummaries(containerEl)).toEqual(['Page 1 of 3, total items: 60']);
  });

  it('passes TASK and CALENDAR queries straight to the original execute', async () => {
    const { api } = createHarness();
    const containerEl = createDiv();

    await api.execute('TASK FROM ""', containerEl, createOwner(), FILE_PATH);
    await api.execute('CALENDAR file.ctime', containerEl, createOwner(), FILE_PATH);

    expect(api.executeCalls.map((call) => call.source)).toEqual(['TASK FROM ""', 'CALENDAR file.ctime']);
  });

  it('patches a reloaded API when the plugin announces it, and patches each API once', async () => {
    const { app, setPluginApi } = createHarness();
    const reloadedApi = new FakeDataviewApi(app);
    setPluginApi(reloadedApi);

    app.metadataCache.trigger('dataview:api-ready');
    app.metadataCache.trigger('dataview:api-ready');
    const containerEl = createDiv();
    await reloadedApi.table(['Number'], rows(), containerEl, createOwner(), FILE_PATH);

    expect(reloadedApi.tableCalls).toHaveLength(1);
    expect(reloadedApi.tableCalls[0]?.values).toEqual(rows().slice(0, PAGE_SIZE));
    expect(containerEl.querySelectorAll(':scope .dataview-pagination-pager')).toHaveLength(1);
  });

  it('patches a re-enabled API when Obsidian reports the plugin list changed', async () => {
    const { app, setPluginApi } = createHarness();
    const reloadedApi = new FakeDataviewApi(app);
    setPluginApi(reloadedApi);

    app.plugins.trigger('changed');
    const containerEl = createDiv();
    await reloadedApi.list(numbers(), containerEl, createOwner(), FILE_PATH);

    expect(reloadedApi.listCalls).toHaveLength(1);
    expect(reloadedApi.listCalls[0]?.values).toEqual(numbers().slice(0, PAGE_SIZE));
  });

  it('does nothing while the plugin is not loaded', () => {
    const app = App.createConfigured__().asOriginalType__();
    vi.spyOn(app.plugins, 'getPlugin').mockReturnValue(null);
    const component = new DataviewPaginationComponent({ app, getSettings: (): PluginSettings => new PluginSettings() });

    expect(() => {
      component.load();
    }).not.toThrow();
    loadedComponents.push(component);
  });

  it('restores the original methods when unloaded', async () => {
    const { api, component } = createHarness();
    component.unload();
    const containerEl = createDiv();

    await api.table(['Number'], rows(), containerEl, createOwner(), FILE_PATH);

    expect(api.tableCalls[0]?.values).toEqual(rows());
    expect(containerEl.querySelector(':scope .dataview-pagination-pager')).toBeNull();
  });
});

async function clickNext(containerEl: HTMLElement, pagerIndex: number): Promise<void> {
  const pagerEl = containerEl.querySelectorAll(':scope .dataview-pagination-pager')[pagerIndex];
  const buttonEl = [...(pagerEl?.querySelectorAll<HTMLButtonElement>(':scope button') ?? [])].find((button) => button.textContent === 'Next');
  if (!buttonEl) {
    throw new Error('No Next button.');
  }
  buttonEl.click();
  await waitForAllAsyncOperations();
}

function createHarness(): Harness {
  const app = App.createConfigured__().asOriginalType__();
  const api = new FakeDataviewApi(app);
  app.plugins.loadingPluginId = null;
  const getPluginSpy = vi.spyOn(app.plugins, 'getPlugin');
  function setPluginApi(pluginApi: DataviewApi): void {
    getPluginSpy.mockReturnValue(strictProxy<DataviewPluginHost>({ api: pluginApi }));
  }
  setPluginApi(api);
  const settings = new PluginSettings();
  settings.pageSizes = String(PAGE_SIZE);
  const component = new DataviewPaginationComponent({ app, getSettings: (): PluginSettings => settings });
  component.load();
  loadedComponents.push(component);
  return { api, app, component, setPluginApi, settings };
}

function createOwner(): ObsidianComponent {
  const owner = new Component();
  owner.load();
  loadedComponents.push(owner);
  return owner;
}

function createScriptBlock(): ScriptBlock {
  const containerEl = createDiv();
  const owner = new FakeScriptRenderer(containerEl);
  owner.load();
  loadedComponents.push(owner);
  return {
    containerEl,
    owner,
    async run(script): Promise<void> {
      owner.script = script;
      await owner.render();
      await waitForAllAsyncOperations();
    }
  };
}

function getJumpInput(containerEl: HTMLElement, pagerIndex: number): HTMLInputElement {
  const jumpEl = containerEl.querySelectorAll<HTMLInputElement>(':scope input[type="number"]')[pagerIndex];
  if (!jumpEl) {
    throw new Error('No jump box.');
  }
  return jumpEl;
}

function getSummaries(containerEl: HTMLElement): string[] {
  return [...containerEl.querySelectorAll(':scope .dataview-pagination-summary')].map((summaryEl) => summaryEl.textContent);
}

function getSummary(containerEl: HTMLElement): string {
  return containerEl.querySelector(':scope .dataview-pagination-summary')?.textContent ?? '';
}

function numbers(): number[] {
  return Array.from({ length: ITEM_COUNT }, (_, index) => index + 1);
}

function rows(): number[][] {
  return numbers().map((value) => [value]);
}
