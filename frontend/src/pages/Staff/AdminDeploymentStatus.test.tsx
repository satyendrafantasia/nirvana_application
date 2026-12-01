import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ADMIN_MENU } from '../../components/layout/FeatureMenu';
import { isAppRoute } from '../../seo/routes';
import { DeploymentDetails, type DeploymentStatus } from './AdminDeploymentStatus';

const snapshot: DeploymentStatus = {
  liveCommit: 'a'.repeat(40), deployedAt: '2026-12-01T18:21:21Z', observedAt: new Date().toISOString(),
  lastDeployment: { outcome: 'SUCCEEDED', commit: 'a'.repeat(40), ciAttempt: '123/2', at: '2026-12-01T18:21:21Z' }
};

describe('admin deployment status', () => {
  it('links the live SHA and exact CI attempt and shows times in IST', () => {
    const html = renderToStaticMarkup(<DeploymentDetails data={snapshot} />);
    for (const text of ['Succeeded', snapshot.liveCommit, 'IST', '/actions/runs/123/attempts/2']) expect(html).toContain(text);
    const link = ADMIN_MENU.flatMap(group => group.items).find(item => item.to === '/admin/deployment-status');
    expect(link?.need).toBe('admin');
    expect(isAppRoute('/admin/deployment-status')).toBe(true);
  });
  it('separates rollback from a pending commit and flags an old observation', () => {
    const html = renderToStaticMarkup(<DeploymentDetails data={{ ...snapshot, pendingCommit: 'b'.repeat(40),
      observedAt: '2020-01-01T00:00:00Z', lastDeployment: { ...snapshot.lastDeployment!, outcome: 'ROLLED_BACK' } }} />);
    for (const text of ['Rolled back', 'aaaaaaa', 'bbbbbbb', 'delayed']) expect(html).toContain(text);
  });
});
