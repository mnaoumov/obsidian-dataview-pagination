import type { Component } from 'obsidian';

import { MarkdownRenderChild } from 'obsidian';

import type { PagedViewState } from './paged-view-component.ts';

import { withoutPagerStates } from './paged-view-component.ts';

/**
 * A view that can tell what the reader had chosen and was doing in it, and put that back in the view after it.
 */
export interface BlockView {
  readonly getState: () => null | PagedViewState;
  readonly restorePagers: () => void;
}

/**
 * The call that drew a view. Each kind is counted on its own.
 */
export type BlockViewKind = 'list' | 'query' | 'table';

/**
 * Parameters for {@link BlockViews.add}.
 */
export interface BlockViewsAddParams<TView extends BlockView & Component> {
  readonly createView: (initialState: null | PagedViewState) => TView;
  readonly kind: BlockViewKind;
  readonly owner: Component;
}

/**
 * `Dataview`'s renderer of a `dataviewjs` block or an inline `$=` query, which runs the script once per `render` call.
 */
interface ScriptRenderer {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The method is wrapped on the instance to follow the runs.
  render: () => Promise<void>;
}

interface TrackedView {
  readonly key: string;
  readonly kind: BlockViewKind;
  readonly view: BlockView & Component;
}

class Block {
  private isScriptRunning = true;
  private runNumber = 0;
  private readonly states = new Map<string, null | PagedViewState>();
  private views: readonly TrackedView[] = [];

  /**
   * Follows the runs of a script. The first run is already under way, because a block is followed from its first view on.
   *
   * @param owner - The renderer that runs the script.
   */
  public constructor(private readonly owner: Component & ScriptRenderer) {
    const originalRender = owner.render.bind(owner);
    owner.render = async (): Promise<void> => {
      this.runNumber++;
      const { runNumber } = this;
      this.endEarlierRun();
      this.isScriptRunning = true;
      try {
        await originalRender();
      } finally {
        // An earlier run may end after this one began.
        if (runNumber === this.runNumber) {
          this.isScriptRunning = false;
          // An inline query draws outside the document and replaces the earlier output only at the end of its run.
          for (const { view } of this.views) {
            view.restorePagers();
          }
        }
      }
    };
  }

  public add<TView extends BlockView & Component>(createView: (initialState: null | PagedViewState) => TView, kind: BlockViewKind): TView {
    const position = this.views.filter((trackedView) => trackedView.kind === kind).length;
    const key = `${kind}-${String(position)}`;
    // Once the script has ended, a view comes from something the reader did, such as picking a filter, and is a new result.
    const view = this.owner.addChild(createView(this.isScriptRunning ? this.states.get(key) ?? null : null));
    this.views = [...this.views, { key, kind, view }];
    return view;
  }

  /**
   * Runs before the block is emptied, so each view can still tell which of its controls has the focus. What a view that
   * the earlier run left out had is dropped, unless that run is still going and may not have got to the view yet.
   */
  private endEarlierRun(): void {
    if (!this.isScriptRunning) {
      for (const [key, state] of this.states) {
        this.states.set(key, withoutPagerStates(state));
      }
    }
    for (const { key, view } of this.views) {
      this.states.set(key, view.getState());
      this.owner.removeChild(view);
    }
    this.views = [];
  }
}

/**
 * Carries the page, the page size, a half-typed page number and the keyboard focus of the views a `dataviewjs` script
 * draws over to the next run of the script.
 *
 * On a refresh `Dataview` runs the whole script again with the same component. The views of the earlier run are then
 * unloaded, and the n-th view of each kind starts where the n-th of that kind was. An open page size dropdown closes,
 * because its element leaves the document, and the new one gets the focus.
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
    const { createView, kind, owner } = params;
    if (!isScriptRenderer(owner)) {
      return owner.addChild(createView(null));
    }

    let block = this.blocks.get(owner);
    if (!block) {
      block = new Block(owner);
      this.blocks.set(owner, block);
    }
    return block.add(createView, kind);
  }
}

function isScriptRenderer(owner: Component): owner is Component & ScriptRenderer {
  return owner instanceof MarkdownRenderChild && 'render' in owner && typeof owner.render === 'function';
}
