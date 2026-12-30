import type { App } from 'obsidian';

import { registerAsyncEvent } from '@mnaoumov/obsidian-lib/components/async-events-component';
import { MonkeyAroundComponent } from '@mnaoumov/obsidian-lib/components/monkey-around-component';
import { DATAVIEW_PLUGIN_ADAPTER } from '@mnaoumov/obsidian-lib/dataview';
import {
  getThirdPartyPluginApi,
  watchThirdPartyPluginApi
} from '@mnaoumov/obsidian-lib/plugin/third-party-plugin';
import { noopAsync } from '@mnaoumov/typescript-lib/function';

import type {
  DataviewApi,
  DataviewPluginApi
} from './dataview-api.ts';
import type {
  PagedViewState,
  RenderPage
} from './paged-view-component.ts';
import type { PluginSettings } from './plugin-settings.ts';

import { BlockViews } from './block-views.ts';
import { toPaginationApi } from './dataview-api.ts';
import { PagedQueryComponent } from './paged-query-component.ts';
import { PagedViewComponent } from './paged-view-component.ts';
import { parsePageSizes } from './pagination.ts';

const PAGED_QUERY_PATTERN = /^\s*(?:list|table)\b/iu;

/**
 * Parameters for {@link DataviewPaginationComponent}.
 */
export interface DataviewPaginationComponentConstructorParams {
  readonly app: App;
  readonly getSettings: () => PluginSettings;
}

/**
 * Wraps the three entry points every `Dataview` table and list goes through, so each one is drawn a page at a time by
 * `Dataview`'s own renderer. TASK and CALENDAR queries pass through untouched.
 */
export class DataviewPaginationComponent extends MonkeyAroundComponent {
  private readonly app: App;
  private readonly blockViews = new BlockViews();
  private readonly getSettings: () => PluginSettings;
  private isRenderingPage = false;
  private patchedApi: DataviewApi | null = null;

  public constructor(params: DataviewPaginationComponentConstructorParams) {
    super();
    this.app = params.app;
    this.getSettings = params.getSettings;
  }

  /**
   * `Dataview` is an optional dependency: without it the plugin has nothing to page, so it loads anyway and patches each
   * API the plugin publishes. The watch follows `Dataview` through enable, disable and reload; `dataview:api-ready`
   * and layout ready stay as triggers too, because `Dataview` is not built on obsidian-lib and so announces a fresh API
   * only through its own event.
   */
  public override onload(): void {
    super.onload();
    const dataviewApiRef = watchThirdPartyPluginApi({ adapter: DATAVIEW_PLUGIN_ADAPTER, app: this.app, component: this });
    registerAsyncEvent(
      this,
      dataviewApiRef.on('change', () => {
        this.patchApi(dataviewApiRef.value);
      })
    );
    this.registerEvent(this.app.metadataCache.on('dataview:api-ready' as 'resolved', this.patchCurrentApi.bind(this)));
    this.app.workspace.onLayoutReady(this.patchCurrentApi.bind(this));
    this.patchApi(dataviewApiRef.value);
  }

  private createPagedView(
    containerEl: HTMLElement,
    initialState: null | PagedViewState,
    renderPage: RenderPage<unknown>
  ): PagedViewComponent<unknown> {
    const settings = this.getSettings();
    return new PagedViewComponent<unknown>({
      containerEl,
      initialState,
      pagerPlacement: settings.pagerPlacement,
      pageSizes: parsePageSizes(settings.pageSizes),
      renderPage,
      shouldScrollToTopOnPageChange: settings.shouldScrollToTopOnPageChange,
      shouldShowPagerForShortResults: settings.shouldShowPagerForShortResults
    });
  }

  private patchApi(pluginApi: DataviewPluginApi | null): void {
    if (!pluginApi) {
      return;
    }
    const api = toPaginationApi(pluginApi);
    if (api === this.patchedApi) {
      return;
    }
    this.patchedApi = api;
    this.patchTable(api);
    this.patchList(api);
    this.patchExecute(api);
  }

  private patchCurrentApi(): void {
    this.patchApi(getThirdPartyPluginApi({ adapter: DATAVIEW_PLUGIN_ADAPTER, app: this.app }));
  }

  private patchExecute(api: DataviewApi): void {
    this.registerMethodPatch({
      $object: api,
      methodName: 'execute',
      patchHandler: ({ fallback, originalArguments: [source, container, component, filePath], originalMethodBound }) => {
        if (this.shouldPassThrough() || !PAGED_QUERY_PATTERN.test(source)) {
          return fallback();
        }
        const settings = this.getSettings();
        this.blockViews.add({
          containerEl: container,
          createView: (initialState) =>
            new PagedQueryComponent({
              api,
              containerEl: container,
              filePath,
              initialState,
              pagerPlacement: settings.pagerPlacement,
              pageSizes: parsePageSizes(settings.pageSizes),
              renderFallback: (fallbackEl, fallbackComponent): Promise<void> => originalMethodBound(source, fallbackEl, fallbackComponent, filePath),
              renderList: (values, pageEl, pageComponent): Promise<void> => this.renderUnpaged(() => api.list(values, pageEl, pageComponent, filePath)),
              renderTable: (headers, values, pageEl, pageComponent): Promise<void> => this.renderUnpaged(() => api.table(headers, values, pageEl, pageComponent, filePath)),
              shouldScrollToTopOnPageChange: settings.shouldScrollToTopOnPageChange,
              shouldShowPagerForShortResults: settings.shouldShowPagerForShortResults,
              source
            }),
          kind: 'query',
          owner: component
        });
        return noopAsync();
      }
    });
  }

  private patchList(api: DataviewApi): void {
    this.registerMethodPatch({
      $object: api,
      methodName: 'list',
      patchHandler: ({ fallback, originalArguments: [values, container, component, filePath], originalMethodBound }) => {
        if (this.shouldPassThrough() || !isIterable(values)) {
          return fallback();
        }
        const pagedView = this.blockViews.add({
          containerEl: container,
          createView: (initialState) => this.createPagedView(container, initialState, (pageItems, pageEl, pageComponent) => originalMethodBound(pageItems, pageEl, pageComponent, filePath)),
          kind: 'list',
          owner: component
        });
        return pagedView.setItems([...values]);
      }
    });
  }

  private patchTable(api: DataviewApi): void {
    this.registerMethodPatch({
      $object: api,
      methodName: 'table',
      patchHandler: ({ fallback, originalArguments: [headers, values, container, component, filePath], originalMethodBound }) => {
        if (this.shouldPassThrough() || !isIterable(values)) {
          return fallback();
        }
        const pagedView = this.blockViews.add({
          containerEl: container,
          createView: (initialState) => this.createPagedView(container, initialState, (pageItems, pageEl, pageComponent) => originalMethodBound(headers, pageItems, pageEl, pageComponent, filePath)),
          kind: 'table',
          owner: component
        });
        return pagedView.setItems([...values]);
      }
    });
  }

  /**
   * Calls a patched renderer for a slice that is already one page, so it draws the slice instead of paging it again.
   * The patches read the flag synchronously on entry, so it is cleared before anything else can run.
   *
   * @param render - The renderer call.
   * @returns The renderer's promise.
   */
  private renderUnpaged(render: () => Promise<void>): Promise<void> {
    this.isRenderingPage = true;
    try {
      return render();
    } finally {
      this.isRenderingPage = false;
    }
  }

  private shouldPassThrough(): boolean {
    return this.isRenderingPage || !this.getSettings().isPaginationEnabled;
  }
}

function isIterable(value: unknown): value is Iterable<unknown> {
  return typeof value === 'object' && value !== null && typeof (value as Iterable<unknown>)[Symbol.iterator] === 'function';
}
