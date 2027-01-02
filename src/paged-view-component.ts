import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';
import { invokeAsyncSafely } from '@mnaoumov/typescript-lib/async';
import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';
import { Component } from 'obsidian';

import type { PagerPlacement } from './pagination.ts';

import {
  clampPage,
  getPageCount,
  getPageItems,
  getVisiblePageNumbers
} from './pagination.ts';

const FALLBACK_PAGE_SIZE = 50;

/**
 * Parameters for {@link PagedViewComponent}.
 */
export interface PagedViewComponentConstructorParams<T> {
  /**
   * Where the view adds its elements, after whatever is there already. Other views may share it.
   */
  readonly containerEl: HTMLElement;
  /**
   * Where an earlier view of the same result was left. It is ignored when the settings now give another page size.
   */
  readonly initialState: null | PagedViewState;
  readonly pagerPlacement: PagerPlacement;
  readonly pageSizes: readonly number[];
  readonly renderPage: RenderPage<T>;
  readonly shouldScrollToTopOnPageChange: boolean;
  readonly shouldShowPagerForShortResults: boolean;
}

/**
 * What the reader has chosen in a paged view.
 */
export interface PagedViewState {
  /**
   * Whether the reader picked the page size, rather than getting the first one of the setting.
   */
  readonly isPageSizeChosen: boolean;
  readonly page: number;
  /**
   * What the reader was doing in each pager, in the order of the pagers. It is empty when no pager was shown.
   */
  readonly pagers: readonly PagerState[];
  readonly pageSize: number;
}

/**
 * A control of a pager. A number is the button of that page.
 */
export type PagerControl = 'first' | 'jump' | 'last' | 'next' | 'pageSize' | 'previous' | number;

/**
 * What the reader was doing in one pager.
 */
export interface PagerState {
  readonly focusedControl: null | PagerControl;
  /**
   * The page number typed into the jump box and not yet jumped to.
   */
  readonly jumpText: string;
}

/**
 * Draws one page of items.
 */
export type RenderPage<T> = (pageItems: T[], containerEl: HTMLElement, component: Component) => Promise<void> | void;

interface PagedViewComponentAddPageButtonParams {
  readonly accessibleLabel: string;
  readonly containerEl: HTMLElement;
  readonly getTargetPage: () => number;
  readonly label: string;
}

/**
 * The controls of one pager. They stay in the document from render to render; only the page numbers are replaced.
 */
interface PagerControls {
  readonly firstEl: HTMLButtonElement;
  readonly jumpEl: HTMLInputElement;
  readonly lastEl: HTMLButtonElement;
  readonly navigationEl: HTMLElement;
  readonly nextEl: HTMLButtonElement;
  readonly pageNumbers: null | PagerPageNumbers;
  readonly previousEl: HTMLButtonElement;
  readonly selectEl: HTMLSelectElement;
  readonly summaryEl: HTMLElement;
}

interface PagerPageNumbers {
  readonly buttonEls: ReadonlyMap<number, HTMLButtonElement>;
  readonly currentEl: HTMLButtonElement;
  readonly els: readonly HTMLElement[];
  readonly page: number;
  readonly pageCount: number;
}

/**
 * Shows a list of items one page at a time, with page controls below it, above it, or both.
 *
 * Every page gets its own child component, so whatever the previous page rendered is unloaded with it. Every pager is
 * updated from the same state on each render, so two pagers never disagree. When asked to, a page change made from a
 * pager scrolls the view's top into sight, so the reader starts the new page at its first row; a refresh never scrolls.
 *
 * A pager's controls are updated in place, because a DQL view is given its items again after any change in the vault, also
 * while the reader is typing a page number, has the page size dropdown open or is turning pages from the keyboard.
 *
 * Each pager is a `nav` landmark whose controls carry accessible names. One visually hidden live region, kept outside
 * the pagers so that two pagers announce once, reads the page summary out whenever it changes.
 */
export class PagedViewComponent<T> extends ComponentEx {
  private readonly contentEl: HTMLElement;
  private isPageSizeChosen = false;
  private items: T[] = [];
  private page = 1;
  private pageComponent: Component | null = null;
  private readonly pagerControls = new Map<HTMLElement, PagerControls>();
  private readonly pagerEls: readonly HTMLElement[];
  private pageSize: number;
  private readonly pageSizes: readonly number[];
  /**
   * What the reader was doing in the pagers of the earlier view, until it is put back.
   */
  private pendingPagerStates: null | readonly PagerState[] = null;
  private readonly renderPage: RenderPage<T>;
  private readonly shouldScrollToTopOnPageChange: boolean;
  private readonly shouldShowPagerForShortResults: boolean;
  private readonly statusEl: HTMLElement;
  /**
   * The first element of the view. The container is no stand-in for it, because other output can stand above the view there.
   */
  private readonly topEl: HTMLElement;

  public constructor(params: PagedViewComponentConstructorParams<T>) {
    super();
    this.pageSizes = params.pageSizes;
    this.pageSize = params.pageSizes[0] ?? FALLBACK_PAGE_SIZE;
    const { initialState } = params;
    if (initialState && (initialState.pageSize === this.pageSize || (initialState.isPageSizeChosen && this.pageSizes.includes(initialState.pageSize)))) {
      this.isPageSizeChosen = initialState.isPageSizeChosen;
      this.page = initialState.page;
      this.pageSize = initialState.pageSize;
      this.pendingPagerStates = initialState.pagers;
    }
    this.renderPage = params.renderPage;
    this.shouldScrollToTopOnPageChange = params.shouldScrollToTopOnPageChange;
    this.shouldShowPagerForShortResults = params.shouldShowPagerForShortResults;
    const { containerEl, pagerPlacement } = params;
    const isBoth = pagerPlacement === 'both';
    const pagerEls: HTMLElement[] = [];
    if (pagerPlacement !== 'below') {
      pagerEls.push(createPagerEl(containerEl, 'above', isBoth ? 'Pagination above the results' : 'Pagination'));
    }
    this.contentEl = containerEl.createDiv({ cls: 'dataview-pagination-content' });
    if (pagerPlacement !== 'above') {
      pagerEls.push(createPagerEl(containerEl, 'below', isBoth ? 'Pagination below the results' : 'Pagination'));
    }
    this.pagerEls = pagerEls;
    this.topEl = pagerPlacement === 'below' ? this.contentEl : ensureNonNullable(pagerEls[0]);
    this.statusEl = containerEl.createDiv({
      attr: { 'aria-atomic': 'true', 'aria-live': 'polite', 'role': 'status' },
      cls: 'dataview-pagination-status'
    });
  }

  /**
   * Gets what the reader has chosen and was doing, for a later view of the same result to start from. The focus can
   * only be read while the view is still in the document.
   *
   * @returns The page, the page size and the state of the pagers.
   */
  public getState(): PagedViewState {
    return {
      isPageSizeChosen: this.isPageSizeChosen,
      page: this.page,
      pagers: this.pendingPagerStates ?? [...this.pagerControls.values()].map((controls) => getPagerState(controls)),
      pageSize: this.pageSize
    };
  }

  /**
   * Puts back what the reader was doing in the pagers of the earlier view, once. It does nothing before the pagers are
   * drawn, which then do it themselves if they are in the document. A view drawn outside it cannot take the focus, so
   * whoever puts it into the document calls this afterwards.
   */
  public restorePagers(): void {
    if (this.pagerControls.size === 0) {
      return;
    }
    const pagerStates = this.pendingPagerStates ?? [];
    this.pendingPagerStates = null;
    for (const [index, controls] of [...this.pagerControls.values()].entries()) {
      const pagerState = pagerStates[index];
      if (pagerState) {
        restorePagerState(controls, pagerState);
      }
    }
  }

  /**
   * Replaces the items, keeping the current page when it still exists.
   *
   * @param items - The new items.
   */
  public async setItems(items: T[]): Promise<void> {
    this.items = items;
    await this.render();
  }

  private addPageButton(params: PagedViewComponentAddPageButtonParams): HTMLButtonElement {
    const buttonEl = params.containerEl.createEl('button', { attr: { 'aria-label': params.accessibleLabel }, text: params.label });
    buttonEl.addEventListener('click', () => {
      invokeAsyncSafely(() => this.goToPage(params.getTargetPage()));
    });
    return buttonEl;
  }

  private createPageNumbers(navigationEl: HTMLElement, pageCount: number): PagerPageNumbers {
    const els: HTMLElement[] = [];
    const buttonEls = new Map<number, HTMLButtonElement>();
    const visiblePages = getVisiblePageNumbers(this.page, pageCount);
    if (!visiblePages.includes(1)) {
      els.push(createEllipsis(navigationEl));
    }
    for (const visiblePage of visiblePages) {
      const buttonEl = this.addPageButton({
        accessibleLabel: `Page ${String(visiblePage)}`,
        containerEl: navigationEl,
        getTargetPage: () => visiblePage,
        label: String(visiblePage)
      });
      buttonEls.set(visiblePage, buttonEl);
      els.push(buttonEl);
    }
    if (!visiblePages.includes(pageCount)) {
      els.push(createEllipsis(navigationEl));
    }

    const currentEl = ensureNonNullable(buttonEls.get(this.page));
    currentEl.addClass('dataview-pagination-current');
    currentEl.setAttr('aria-current', 'page');
    return { buttonEls, currentEl, els, page: this.page, pageCount };
  }

  private createPagerControls(pagerEl: HTMLElement): PagerControls {
    const navigationEl = pagerEl.createDiv({ cls: 'dataview-pagination-navigation' });
    const firstEl = this.addPageButton({ accessibleLabel: 'First page', containerEl: navigationEl, getTargetPage: () => 1, label: 'First' });
    const previousEl = this.addPageButton({
      accessibleLabel: 'Previous page',
      containerEl: navigationEl,
      getTargetPage: () => this.page - 1,
      label: 'Previous'
    });
    const nextEl = this.addPageButton({ accessibleLabel: 'Next page', containerEl: navigationEl, getTargetPage: () => this.page + 1, label: 'Next' });
    const lastEl = this.addPageButton({ accessibleLabel: 'Last page', containerEl: navigationEl, getTargetPage: () => this.getPageCount(), label: 'Last' });

    const optionsEl = pagerEl.createDiv({ cls: 'dataview-pagination-options' });
    optionsEl.createSpan({ attr: { 'aria-hidden': 'true' }, text: 'Items per page: ' });
    const selectEl = optionsEl.createEl('select', { attr: { 'aria-label': 'Items per page' }, cls: 'dropdown' });
    for (const pageSize of this.getPageSizeChoices()) {
      selectEl.createEl('option', { text: String(pageSize), value: String(pageSize) });
    }
    selectEl.addEventListener('change', () => {
      this.isPageSizeChosen = true;
      this.pageSize = Number(selectEl.value);
      invokeAsyncSafely(() => this.goToPage(1));
    });

    optionsEl.createSpan({ attr: { 'aria-hidden': 'true' }, text: 'Jump to page: ' });
    const jumpEl = optionsEl.createEl('input', { attr: { min: 1 }, type: 'number' });
    jumpEl.addEventListener('keydown', (event_) => {
      if (event_.key !== 'Enter' || jumpEl.value === '' || !jumpEl.reportValidity()) {
        return;
      }
      const page = Number(jumpEl.value);
      jumpEl.value = '';
      invokeAsyncSafely(() => this.goToPage(page));
    });

    const summaryEl = pagerEl.createDiv({ cls: 'dataview-pagination-summary' });
    return { firstEl, jumpEl, lastEl, navigationEl, nextEl, pageNumbers: null, previousEl, selectEl, summaryEl };
  }

  private getPageCount(): number {
    return getPageCount(this.items.length, this.pageSize);
  }

  private getPageSizeChoices(): readonly number[] {
    return this.pageSizes.length > 0 ? this.pageSizes : [this.pageSize];
  }

  private getSummaryText(pageCount: number): string {
    return `Page ${String(this.page)} of ${String(pageCount)}, total items: ${String(this.items.length)}`;
  }

  private async goToPage(page: number): Promise<void> {
    this.page = page;
    await this.render();
    if (this.shouldScrollToTopOnPageChange) {
      this.topEl.scrollIntoView({ block: 'start' });
    }
  }

  private isPagerVisible(): boolean {
    return this.shouldShowPagerForShortResults || this.items.length > Math.min(...this.getPageSizeChoices());
  }

  private async render(): Promise<void> {
    this.page = clampPage(this.page, this.getPageCount());

    if (this.pageComponent) {
      this.removeChild(this.pageComponent);
    }
    this.pageComponent = this.addChild(new Component());
    this.contentEl.empty();

    const isPagerVisible = this.isPagerVisible();
    this.contentEl.toggleClass('dataview-pagination-paged', isPagerVisible);
    const pageItems = isPagerVisible ? getPageItems(this.items, this.page, this.pageSize) : this.items;
    await this.renderPage(pageItems, this.contentEl, this.pageComponent);

    this.updatePagers();
  }

  private updatePageNumbers(controls: PagerControls, pageCount: number): PagerPageNumbers {
    const { firstEl, lastEl, navigationEl, nextEl, pageNumbers: oldPageNumbers, previousEl } = controls;
    if (oldPageNumbers?.page === this.page && oldPageNumbers.pageCount === pageCount) {
      return oldPageNumbers;
    }

    const newPageNumbers = this.createPageNumbers(navigationEl, pageCount);
    nextEl.before(...newPageNumbers.els);

    // The focus moves before its button is disabled or removed, because either would drop it to the document body.
    const isFirstPage = this.page === 1;
    const isLastPage = this.page === pageCount;
    const disabledEls = [...(isFirstPage ? [firstEl, previousEl] : []), ...(isLastPage ? [nextEl, lastEl] : [])];
    if (disabledEls.some((el) => isFocused(el))) {
      newPageNumbers.currentEl.focus({ preventScroll: true });
    }
    for (const [page, buttonEl] of oldPageNumbers?.buttonEls ?? []) {
      if (isFocused(buttonEl)) {
        (newPageNumbers.buttonEls.get(page) ?? newPageNumbers.currentEl).focus({ preventScroll: true });
      }
    }

    firstEl.disabled = isFirstPage;
    previousEl.disabled = isFirstPage;
    nextEl.disabled = isLastPage;
    lastEl.disabled = isLastPage;
    for (const el of oldPageNumbers?.els ?? []) {
      el.remove();
    }
    return newPageNumbers;
  }

  private updatePager(pagerEl: HTMLElement, pageCount: number): void {
    const controls = this.pagerControls.get(pagerEl) ?? this.createPagerControls(pagerEl);
    this.pagerControls.set(pagerEl, { ...controls, pageNumbers: this.updatePageNumbers(controls, pageCount) });

    const { jumpEl, selectEl, summaryEl } = controls;
    selectEl.value = String(this.pageSize);
    jumpEl.max = String(pageCount);
    jumpEl.setAttr('aria-label', `Jump to page, 1 to ${String(pageCount)}`);
    summaryEl.setText(this.getSummaryText(pageCount));
  }

  private updatePagers(): void {
    // Read after the page was drawn, because another render may have changed the items or the page size meanwhile.
    const pageCount = this.getPageCount();
    const isPagerVisible = this.isPagerVisible();
    for (const pagerEl of this.pagerEls) {
      if (isPagerVisible) {
        this.updatePager(pagerEl, pageCount);
      } else {
        pagerEl.empty();
        this.pagerControls.delete(pagerEl);
      }
    }

    if (!isPagerVisible) {
      this.pendingPagerStates = null;
    } else if (this.contentEl.isConnected) {
      this.restorePagers();
    }

    // Only a changed text is written, so a refresh that leaves the summary as it was announces nothing.
    const statusText = isPagerVisible ? this.getSummaryText(pageCount) : '';
    if (this.statusEl.textContent !== statusText) {
      this.statusEl.setText(statusText);
    }
  }
}

/**
 * Forgets what the reader was doing in the pagers. That is for the very next view only: brought back any later, the focus
 * would move while the reader is busy elsewhere.
 *
 * @param state - The state of a view, if any.
 * @returns The page and the page size alone, if any.
 */
export function withoutPagerStates(state: null | PagedViewState): null | PagedViewState {
  return state && { ...state, pagers: [] };
}

function createEllipsis(navigationEl: HTMLElement): HTMLElement {
  return navigationEl.createSpan({ attr: { 'aria-hidden': 'true' }, text: '...' });
}

function createPagerEl(containerEl: HTMLElement, placement: 'above' | 'below', label: string): HTMLElement {
  return containerEl.createEl('nav', {
    attr: { 'aria-label': label },
    cls: ['dataview-pagination-pager', `dataview-pagination-pager-${placement}`]
  });
}

function getControlEls(controls: PagerControls): ReadonlyMap<PagerControl, HTMLButtonElement | HTMLInputElement | HTMLSelectElement> {
  const { firstEl, jumpEl, lastEl, nextEl, pageNumbers, previousEl, selectEl } = controls;
  return new Map<PagerControl, HTMLButtonElement | HTMLInputElement | HTMLSelectElement>([
    ['first', firstEl],
    ['jump', jumpEl],
    ['last', lastEl],
    ['next', nextEl],
    ['pageSize', selectEl],
    ['previous', previousEl],
    ...ensureNonNullable(pageNumbers).buttonEls
  ]);
}

function getPagerState(controls: PagerControls): PagerState {
  const [focusedControl = null] = [...getControlEls(controls)].find(([, el]) => isFocused(el)) ?? [];
  return { focusedControl, jumpText: controls.jumpEl.value };
}

/**
 * Tells whether an element holds its document's focus, also in a window that is not the active one, for which
 * `isActiveElement()` says no.
 *
 * @param el - The element.
 * @returns Whether the element holds the focus.
 */
function isFocused(el: HTMLElement): boolean {
  return el.ownerDocument.activeElement === el;
}

/**
 * Puts back what the reader was doing in the same pager of the earlier view. The focus went to the document body with that
 * pager, so a focus that is anywhere else by now was moved by the reader and stays there.
 *
 * @param controls - The controls of the pager.
 * @param pagerState - What the reader was doing.
 */
function restorePagerState(controls: PagerControls, pagerState: PagerState): void {
  const { jumpEl, pageNumbers } = controls;
  const { focusedControl, jumpText } = pagerState;
  jumpEl.value = jumpText;
  if (focusedControl === null || !isFocused(jumpEl.ownerDocument.body)) {
    return;
  }
  const controlEl = getControlEls(controls).get(focusedControl);
  const focusableEl = controlEl && !controlEl.disabled ? controlEl : ensureNonNullable(pageNumbers).currentEl;
  focusableEl.focus({ preventScroll: true });
}
