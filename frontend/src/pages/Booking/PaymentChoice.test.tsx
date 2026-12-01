import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PaymentChoice, chooseMethod } from './Payment';

const render = (props: Partial<Parameters<typeof PaymentChoice>[0]>) =>
  renderToStaticMarkup(<PaymentChoice value="ONLINE" online onChange={() => undefined} {...props} />);

describe('choosing how to pay', () => {
  it('offers Razorpay and pay at spa as two buttons, not a dropdown', () => {
    const html = render({});
    expect(html).not.toContain('<select');
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('Pay now with Razorpay');
    expect(html).toContain('Pay at spa');
    expect(html.match(/role="radio"/g)).toHaveLength(2);
    expect(html).toMatch(/aria-checked="true"[^>]*>.*Pay now with Razorpay/);
  });
  it('marks pay at spa when the guest picks it', () => {
    expect(render({ value: 'OFFLINE' })).toMatch(/aria-checked="true"[^>]*>.*Pay at spa/);
  });
  it('still shows Razorpay when it is not set up, as unavailable instead of failing at checkout', () => {
    const html = render({ online: false, value: 'OFFLINE' });
    expect(html).toContain('Pay now with Razorpay');
    expect(html).toMatch(/disabled=""[^>]*>.*Pay now with Razorpay/);
    expect(html).toContain('Online payment isn’t available yet');
    expect(html).toMatch(/aria-checked="true"[^>]*>.*Pay at spa/);
  });
  it('needs no payment choice when a package pays', () => {
    const html = render({ byPackage: true });
    expect(html).toContain('Paid with your package');
    expect(html).not.toContain('role="radio"');
  });
  it('follows a spa that takes payment at the spa only', () => {
    const html = render({ online: false, spaMode: 'AT_SPA', value: 'OFFLINE' });
    expect(html).toMatch(/disabled=""[^>]*>.*Pay now with Razorpay/);
    expect(html).toContain('This spa takes payment at the spa.');
    expect(html).toMatch(/aria-checked="true"[^>]*>.*Pay at spa/);
  });
  it('follows a spa that takes online payment only', () => {
    const html = render({ online: true, offline: false, spaMode: 'ONLINE', value: 'ONLINE' });
    expect(html).toMatch(/disabled=""[^>]*>.*Pay at spa/);
    expect(html).toContain('This spa takes online payment only.');
    expect(html).toMatch(/aria-checked="true"[^>]*>.*Pay now with Razorpay/);
  });
  it("picks the one way a spa allows, or the guest's choice when it allows both", () => {
    expect(chooseMethod({ online: true, offline: true, mode: 'BOTH' }, 'OFFLINE')).toBe('OFFLINE');
    expect(chooseMethod({ online: true, offline: true, mode: 'BOTH' }, 'ONLINE')).toBe('ONLINE');
    expect(chooseMethod({ online: false, offline: true, mode: 'AT_SPA' }, 'ONLINE')).toBe('OFFLINE');
    expect(chooseMethod({ online: true, offline: false, mode: 'ONLINE' }, 'OFFLINE')).toBe('ONLINE');
    expect(chooseMethod({ online: false, offline: false, mode: 'ONLINE' }, 'ONLINE')).toBeNull();
    // An older server answers without `offline`: paying at the spa stays possible.
    expect(chooseMethod({ online: false }, 'ONLINE')).toBe('OFFLINE');
    expect(chooseMethod(undefined, 'ONLINE')).toBe('OFFLINE');
  });
});
