import { describe, expect, it } from 'vitest';
import { startsAtTop } from './scrollOnNavigate';

describe('scroll on navigate', () => {
  it('opens a new page at the top, so footer links visibly go somewhere', () => {
    expect(startsAtTop('PUSH', '/', '/spas')).toBe(true);
    expect(startsAtTop('REPLACE', '/spas', '/packages')).toBe(true);
  });
  it('leaves back/forward and same-page filter changes where they are', () => {
    expect(startsAtTop('POP', '/', '/spas')).toBe(false);
    expect(startsAtTop('PUSH', '/spas', '/spas')).toBe(false);
  });
});
