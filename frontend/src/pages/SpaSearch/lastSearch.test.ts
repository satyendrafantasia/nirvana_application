import { afterEach, describe, expect, it, vi } from 'vitest';
import { lastSearchPath, rememberSearch } from './lastSearch';

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe('last spa search', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('takes "All spas" back to the search the visitor ran', () => {
    vi.stubGlobal('sessionStorage', memory());
    expect(lastSearchPath()).toBe('/spas');
    rememberSearch('city=Jaipur&openNow=true');
    expect(lastSearchPath()).toBe('/spas?city=Jaipur&openNow=true');
    rememberSearch('');
    expect(lastSearchPath()).toBe('/spas');
  });
  it('still works when storage is blocked', () => {
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(() => rememberSearch('city=Pune')).not.toThrow();
    expect(lastSearchPath()).toBe('/spas');
  });
});
