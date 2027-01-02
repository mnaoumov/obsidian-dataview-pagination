import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';
import { invokeAsyncSafely } from '@mnaoumov/typescript-lib/async';
import { Component } from 'obsidian';

import type {
  DataviewApi,
  DataviewQueryResult
} from './dataview-api.ts';
import type {
  PagedViewState,
  RenderPage
} from './paged-view-component.ts';
import type { PagerPlacement } from './pagination.ts';

import {
  PagedViewComponent,
  withoutPagerStates
} from './paged-view-component.ts';

/**
 * Parameters for {@link PagedQueryComponent}.
 */
export interface PagedQueryComponentConstructorParams {
  readonly api: DataviewApi;
  readonly containerEl: HTMLElement;
  readonly filePath: string;
  readonly initialState: null | PagedViewState;
  readonly pagerPlacement: PagerPlacement;
  readonly pageSizes: readonly number[];
  readonly renderFallback: (containerEl: HTMLElement, component: Component) => Promise<void>;
  readonly renderList: (values: unknown[], containerEl: HTMLElement, component: Component) => Promise<void>;
  readonly renderTable: (headers: string[], values: unknown[][], containerEl: HTMLElement, component: Component) => Promise<void>;
  readonly shouldScrollToTopOnPageChange: boolean;
  readonly shouldShowPagerForShortResults: boolean;
  readonly source: string;
}

/**
 * Runs a TABLE or LIST query, shows it one page at a time, and runs it again when the vault changes.
 *
 * A query that fails is handed back to `Dataview`, so its error message stays `Dataview`'s own.
 *
 * It draws into an element of its own, added to the container at once. A `dataviewjs` script draws everything into one
 * container, so emptying that would take the script's other output with it, and the results of several queries would
 * stand in the order the queries ended rather than in the order of the calls.
 */
export class PagedQueryComponent extends ComponentEx {
  private fallbackComponent: Component | null = null;
  private initialState: null | PagedViewState;
  private lastRevision = -1;
  private pagedView: null | PagedViewComponent<unknown> = null;
  private readonly params: PagedQueryComponentConstructorParams;

  private resultType: DataviewQueryResult['type'] | null = null;
  private readonly viewEl: HTMLElement;

  public constructor(params: PagedQueryComponentConstructorParams) {
    super();
    const { api, containerEl, filePath, initialState, pagerPlacement, pageSizes, renderFallback, renderList, renderTable, shouldScrollToTopOnPageChange, shouldShowPagerForShortResults, source } = params;
    this.params = { api, containerEl, filePath, initialState, pagerPlacement, pageSizes, renderFallback, renderList, renderTable, shouldScrollToTopOnPageChange, shouldShowPagerForShortResults, source };
    this.initialState = initialState;
    this.viewEl = containerEl.createDiv();
  }

  /**
   * Gets what the reader has chosen, or what this view was to start from while its query is still running.
   *
   * @returns The page, the page size and the state of the pagers, if any.
   */
  public getState(): null | PagedViewState {
    return this.pagedView?.getState() ?? this.initialState;
  }

  public override onload(): void {
    super.onload();
    this.lastRevision = this.params.api.index.revision;
    this.refresh();
    const maybeRefresh = this.maybeRefresh.bind(this);
    this.registerEvent(this.params.api.app.workspace.on('dataview:refresh-views' as 'quit', maybeRefresh));
    // A view that was hidden when the vault changed is brought up to date when it is shown.
    this.register(this.viewEl.onNodeInserted(maybeRefresh));
  }

  /**
   * Puts back what the reader was doing in the pagers of the earlier view, if the result is drawn by now.
   */
  public restorePagers(): void {
    this.pagedView?.restorePagers();
  }

  private createPagedView(value: DataviewQueryResult): PagedViewComponent<unknown> {
    const { pagerPlacement, pageSizes, renderList, renderTable, shouldScrollToTopOnPageChange, shouldShowPagerForShortResults } = this.params;
    const { initialState } = this;
    this.initialState = withoutPagerStates(initialState);
    const renderPage: RenderPage<unknown> = value.type === 'table'
      ? (pageItems, pageEl, component): Promise<void> => renderTable(value.headers, pageItems as unknown[][], pageEl, component)
      : (pageItems, pageEl, component): Promise<void> => renderList(pageItems, pageEl, component);
    return new PagedViewComponent({ containerEl: this.viewEl, initialState, pagerPlacement, pageSizes, renderPage, shouldScrollToTopOnPageChange, shouldShowPagerForShortResults });
  }

  private maybeRefresh(): void {
    const { api } = this.params;
    if (api.index.revision === this.lastRevision || !this.viewEl.isShown() || !api.settings.refreshEnabled) {
      return;
    }
    this.lastRevision = api.index.revision;
    this.refresh();
  }

  private refresh(): void {
    invokeAsyncSafely(() => this.run());
  }

  private reset(): void {
    if (this.pagedView) {
      this.removeChild(this.pagedView);
      this.pagedView = null;
    }
    if (this.fallbackComponent) {
      this.removeChild(this.fallbackComponent);
      this.fallbackComponent = null;
    }
    this.resultType = null;
    this.viewEl.empty();
  }

  private async run(): Promise<void> {
    const { api, filePath, renderFallback, source } = this.params;
    const result = await api.query(source, filePath);
    if (this.isUnloaded()) {
      // The container may already hold the view of a later run.
      return;
    }

    if (!result.successful || !result.value) {
      this.reset();
      this.initialState = withoutPagerStates(this.initialState);
      this.fallbackComponent = this.addChild(new Component());
      await renderFallback(this.viewEl, this.fallbackComponent);
      return;
    }

    const { value } = result;
    if (this.resultType !== value.type || !this.pagedView) {
      this.reset();
      this.resultType = value.type;
      this.pagedView = this.addChild(this.createPagedView(value));
    }
    await this.pagedView.setItems(value.values);
  }
}
