import { describe, expect, it } from 'vitest';

import { shouldUpdateLiveDecorations } from '@/features/task-panel/MarkdownEditor';

describe('MarkdownEditor Vietnamese IME composition guard', () => {
  it('suppresses live syntax hiding while IME composition is active', () => {
    expect(shouldUpdateLiveDecorations(true, false)).toBe(false);
    expect(shouldUpdateLiveDecorations(true, true)).toBe(false);
  });

  it('keeps raw syntax visible on the focused active cursor line', () => {
    expect(shouldUpdateLiveDecorations(false, true)).toBe(false);
  });

  it('renders live decorations only on inactive lines outside IME composition', () => {
    expect(shouldUpdateLiveDecorations(false, false)).toBe(true);
  });
});
