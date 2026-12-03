import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { staticPagePaths } from './pages';

// Production nginx only serves paths it lists. A page added to the app but not to nginx works from
// in-app links yet returns 404 when opened directly, refreshed or crawled.
const config = readFileSync(new URL('../../../deploy/nginx/default.conf.template', import.meta.url), 'utf8');
const served = [...config.matchAll(/location ~\*? "([^"]+)" \{\s*try_files ([^;]+);/g)]
  .filter(([, , files]) => !files.startsWith('$uri =404'))
  .map(([, pattern]) => new RegExp(pattern));

describe('nginx routes', () => {
  it('serves every page that has its own HTML', () => {
    const missing = staticPagePaths.filter((path) => !served.some((re) => re.test(path)));
    expect(missing).toEqual([]);
  });
  it('serves city pages beyond the listed cities', () => {
    expect(served.some((re) => re.test('/cities/new-town'))).toBe(true);
  });
});
