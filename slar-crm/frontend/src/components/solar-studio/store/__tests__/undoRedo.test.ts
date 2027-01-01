import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignStore } from '../designStore';

const store = () => useDesignStore.getState();
const label = (id: string) => {
  store().pushHistory();
  useDesignStore.setState({ textBlocks: [...store().textBlocks, { id } as any] });
};
const labels = () => store().textBlocks.map((t) => t.id).join('');

describe('undo and redo', () => {
  beforeEach(() => store().startDesign());

  it('brings back every undone step, and forgets them after a new change', () => {
    label('a'); label('b'); label('c');
    store().undo(); store().undo();
    expect(labels()).toBe('a');
    store().redo(); store().redo(); store().redo();
    expect(labels()).toBe('abc');
    store().undo();
    label('d');
    store().redo();
    expect(labels()).toBe('abd');
    for (let i = 0; i < 5; i++) store().undo();
    expect(labels()).toBe('');
  });
});
