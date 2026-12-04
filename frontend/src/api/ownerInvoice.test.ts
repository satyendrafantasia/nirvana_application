import { afterEach, expect, it, vi } from 'vitest';
import client from './client';
import { openOwnerInvoice } from './gstApi';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(['pdf', 'html'] as const)('opens the issued %s through the authenticated spa and booking route', async (format) => {
  vi.useFakeTimers();
  const tab = { location: { href: '' }, close: vi.fn() };
  vi.stubGlobal('window', { open: () => tab });
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:invoice', revokeObjectURL: vi.fn() });
  const get = vi.spyOn(client, 'get').mockResolvedValue({ data: new Blob(['invoice']) });
  await openOwnerInvoice('108', 617, format);
  expect(get).toHaveBeenCalledWith(`/api/owner/spas/108/bookings/617/invoice/${format}`, { responseType: 'blob' });
  expect(tab.location.href).toBe('blob:invoice');
});

it('closes the blank invoice tab if permission has been revoked', async () => {
  const close = vi.fn();
  vi.stubGlobal('window', { open: () => ({ close }) });
  vi.spyOn(client, 'get').mockRejectedValue(new Error('Forbidden'));
  await expect(openOwnerInvoice('108', 617, 'pdf')).rejects.toThrow('Forbidden');
  expect(close).toHaveBeenCalledOnce();
});
