import { useRef, useSyncExternalStore } from 'react';
import { useDesignStore } from '../store/designStore';

type StudioState = ReturnType<typeof useDesignStore.getState>;

interface Tracker {
  used: Set<PropertyKey>;
  seen: StudioState;
  version: number;
  store: StudioState;
  getVersion: () => number;
}

/** Reads the live state, and remembers which fields were asked for. */
function trackedView(used: Set<PropertyKey>): StudioState {
  const read = (key: PropertyKey) => {
    used.add(key);
    return useDesignStore.getState()[key as keyof StudioState];
  };
  return new Proxy({} as StudioState, {
    get: (_, key) => read(key),
    has: (_, key) => key in useDesignStore.getState(),
    ownKeys: () => Reflect.ownKeys(useDesignStore.getState()),
    getOwnPropertyDescriptor: (_, key) =>
      key in useDesignStore.getState() ? { configurable: true, enumerable: true, value: read(key) } : undefined,
  });
}

/**
 * The design store, redrawing only when a field this component (or a child it hands the store to) has read changes.
 * `useDesignStore()` redraws on every change, so moving the mouse would redraw the whole studio.
 * Handlers always see the latest values.
 */
export function useStudioStore(): StudioState {
  const ref = useRef<Tracker>();
  if (!ref.current) {
    const used = new Set<PropertyKey>();
    const tracker: Tracker = {
      used,
      seen: useDesignStore.getState(),
      version: 0,
      store: trackedView(used),
      getVersion: () => {
        const now = useDesignStore.getState();
        if (now !== tracker.seen) {
          for (const key of used) {
            if (!Object.is(now[key as keyof StudioState], tracker.seen[key as keyof StudioState])) {
              tracker.version += 1;
              tracker.store = trackedView(used); // a new object, so hooks that depend on the store run again
              break;
            }
          }
          tracker.seen = now;
        }
        return tracker.version;
      },
    };
    ref.current = tracker;
  }
  useSyncExternalStore(useDesignStore.subscribe, ref.current.getVersion);
  return ref.current.store;
}
