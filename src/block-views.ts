import type { Component } from 'obsidian';

import { MarkdownRenderChild } from 'obsidian';

import type { PagedViewState } from './paged-view-component.ts';

/**
 * A view that can tell when its elements are gone and what the reader had chosen in it.
 */
export interface BlockView {
  readonly getState: () => null | PagedViewState;
  readonly isRemoved: () => boolean;
}

/**
 * The call that drew a view. Each kind is counted on its own.
 */
export type BlockViewKind = 'list' | 'query' | 'table';

/**
 * Parameters for {@link BlockViews.add}.
 */
export interface BlockViewsAddParams<TView extends BlockView & Component> {
  readonly containerEl: HTMLElement;
  readonly createView: (initialState: null | PagedViewState) => TView;
  readonly kind: BlockViewKind;
  readonly owner: Component;
}

interface Block {
  readonly states: Map<string, null | PagedViewState>;
  readonly views: Set<TrackedView>;
}

interface TrackedView {
  readonly key: string;
  readonly kind: BlockViewKind;
  readonly view: BlockView & Component;
}

/**
 * Carries the page and the page size of the views in a `dataviewjs` block over to the next run of its script.
 *
 * On a refresh `Dataview` empties the block and runs the whole script again with the same component, so a view whose
 * elements were taken out of the block belongs to an earlier run. It is unloaded, and the next view of the same kind at
 * the same position starts where it was.
 *
 * Only the block's own container counts. A script fills a container of its own again also when the reader picks another
 * filter, and the new result has to start on page 1.
 */
export class BlockViews {
  private readonly blocks = new WeakMap<Component, Block>();

  /**
   * Creates a view and adds it to its owner.
   *
   * @typeParam TView - The type of the view.
   * @param params - The parameters.
   * @returns The view, loaded when its owner is.
   */
  public add<TView extends BlockView & Component>(params: BlockViewsAddParams<TView>): TView {
    const { containerEl, createView, kind, owner } = params;
    if (!(owner instanceof MarkdownRenderChild) || owner.containerEl !== containerEl) {
      return owner.addChild(createView(null));
    }

    const block = this.blocks.get(owner) ?? { states: new Map<string, null | PagedViewState>(), views: new Set<TrackedView>() };
    this.blocks.set(owner, block);
    for (const trackedView of block.views) {
      if (!trackedView.view.isRemoved()) {
        continue;
      }

      block.states.set(trackedView.key, trackedView.view.getState());
      block.views.delete(trackedView);
      owner.removeChild(trackedView.view);
    }

    const position = [...block.views].filter((trackedView) => trackedView.kind === kind).length;
    const key = `${kind}-${String(position)}`;
    const newView = owner.addChild(createView(block.states.get(key) ?? null));
    block.views.add({ key, kind, view: newView });
    return newView;
  }
}
