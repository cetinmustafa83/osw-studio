import { describe, it, expect } from 'vitest';
import { injectAttributionFooter } from '@/lib/publishing/attribution-footer';

describe('injectAttributionFooter', () => {
  it('leaves pages unchanged: this instance publishes without a credit', () => {
    const page = '<html><body><h1>Hi</h1></body></html>';
    expect(injectAttributionFooter(page)).toBe(page);
    expect(injectAttributionFooter('<h1>Hi</h1>')).toBe('<h1>Hi</h1>');
  });
});
