/*
 * The rows of a playlist, built bit by bit.
 *
 * After every change to a playlist (picture, name, a song removed) the page
 * throws the whole list away and builds all rows again in one go; the window
 * stood still for that long (half a second for 50 songs, more for longer
 * lists). Here the rows that are seen first come at once and the others in
 * the frames after that.
 */
const LIST = 'ytmusic-playlist-shelf-renderer';
/** As many rows as the window shows below the head of the page. */
const firstRows = () => Math.max(8, Math.ceil((innerHeight - 260) / 56));
/** Shorter lists are built in one go as before. */
const MIN_ROWS = 24;
/** Time for further rows in one frame. */
const FRAME_BUDGET_MS = 7;

type Splice = {
  index: number;
  addedCount: number;
  removed: unknown[];
  object: unknown[];
};
type Renderer = {
  hostElement?: HTMLElement;
  stampDomArray_: (items: unknown[], id: string, ...rest: unknown[]) => void;
  stampDomArraySplices_: (
    path: string,
    id: string,
    change: { indexSplices: Splice[] } | undefined,
  ) => void;
};
type Pending = { items: unknown[]; next: number; frame: number };

const patch = () => {
  const sample = document.createElement(LIST) as HTMLElement & {
    inst?: Renderer;
  };
  let owner: Renderer | null = sample.inst ?? null;
  while (owner && !Object.hasOwn(owner, 'stampDomArray_')) {
    owner = Object.getPrototypeOf(owner) as Renderer | null;
  }
  // the page changed its inner workings: it builds its lists on its own
  if (
    !owner ||
    typeof owner.stampDomArray_ !== 'function' ||
    typeof owner.stampDomArraySplices_ !== 'function'
  ) {
    return;
  }

  /* oxlint-disable typescript/unbound-method */
  const buildAll = owner.stampDomArray_;
  const buildSome = owner.stampDomArraySplices_;
  /* oxlint-enable typescript/unbound-method */
  const waiting = new WeakMap<Renderer, Pending>();

  const add = (list: Renderer, pending: Pending, count: number) => {
    const addedCount = Math.min(count, pending.items.length - pending.next);
    const index = pending.next;
    pending.next += addedCount;
    buildSome.call(list, 'data.contents', 'contents', {
      indexSplices: [{ index, addedCount, removed: [], object: pending.items }],
    });
  };
  const forget = (list: Renderer) => {
    const pending = waiting.get(list);
    if (pending) cancelAnimationFrame(pending.frame);
    waiting.delete(list);
    return pending;
  };

  owner.stampDomArray_ = function (this: Renderer, items, id, ...rest) {
    if (id !== 'contents') {
      buildAll.call(this, items, id, ...rest);
      return;
    }
    forget(this);
    if (!Array.isArray(items) || items.length < Math.max(MIN_ROWS, firstRows())) {
      buildAll.call(this, items, id, ...rest);
      return;
    }
    // a copy: the page changes its own list while rows are still missing
    const first = firstRows();
    const pending: Pending = { items: [...items], next: first, frame: 0 };
    buildAll.call(this, pending.items.slice(0, first), id, ...rest);
    const step = () => {
      const start = performance.now();
      try {
        do add(this, pending, 2);
        while (
          pending.next < pending.items.length &&
          performance.now() - start < FRAME_BUDGET_MS
        );
      } catch (error) {
        console.warn('[lyra] playlist rows', error);
        forget(this);
        buildAll.call(this, pending.items, id, ...rest);
        return;
      }
      if (pending.next < pending.items.length) {
        pending.frame = requestAnimationFrame(step);
      } else {
        waiting.delete(this);
      }
    };
    pending.frame = requestAnimationFrame(step);
    waiting.set(this, pending);
  };

  owner.stampDomArraySplices_ = function (this: Renderer, path, id, change) {
    if (id === 'contents') {
      // the change counts on every row being there
      const pending = forget(this);
      if (pending && pending.next < pending.items.length) {
        add(this, pending, pending.items.length);
      }
    }
    buildSome.call(this, path, id, change);
  };
};

let patched = false;
export const buildRowsBitByBit = () => {
  if (patched) return;
  patched = true;
  customElements
    .whenDefined(LIST)
    .then(patch)
    .catch((error) => console.warn('[lyra] playlist rows', error));
};
