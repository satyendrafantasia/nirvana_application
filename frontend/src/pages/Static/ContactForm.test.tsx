import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ContactForm, { CONTACT_TOPICS, ContactSuccess, contactPayload, validateContact, type ContactFields } from './ContactForm';
import { ContactPage } from './CompanyPages';
import ContactMessages from '../Staff/ContactMessages';
import { isAppRoute } from '../../seo/routes';
import { ADMIN_MENU } from '../../components/layout/FeatureMenu';

const render = (node: React.ReactNode, client = new QueryClient()) =>
  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <StaticRouter location="/contact">{node}</StaticRouter>
    </QueryClientProvider>
  );

const valid: ContactFields = {
  name: 'Asha Rao',
  email: 'asha@example.com',
  phone: '',
  topic: 'PARTNERSHIP',
  message: 'I run a spa in Pune and would like to list it.',
  consent: true,
  website: ''
};

describe('contact form', () => {
  it('has every field, the topics, the consent box and a hidden honeypot', () => {
    const html = render(<ContactForm />);
    for (const name of ['name', 'email', 'phone', 'topic', 'message', 'consent', 'website']) expect(html).toContain(`name="${name}"`);
    for (const [value, label] of CONTACT_TOPICS) {
      expect(html).toContain(`value="${value}"`);
      expect(html).toContain(label);
    }
    expect(html).toContain('type="email"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('Phone <span class="contact-optional">(optional)</span>');
    expect(html).toMatch(/class="contact-trap" aria-hidden="true">.*tabindex="-1"/);
    expect(html).toContain('Send message');
  });

  it('accepts a complete message, with or without a phone', () => {
    expect(validateContact(valid)).toEqual({});
    expect(validateContact({ ...valid, phone: '+91 98765-43210' })).toEqual({});
  });

  it('explains each missing or invalid field', () => {
    const empty = validateContact({ name: ' ', email: '', phone: '', topic: '', message: '', consent: false, website: '' });
    expect(Object.keys(empty).sort()).toEqual(['consent', 'email', 'message', 'name', 'topic']);
    expect(validateContact({ ...valid, email: 'asha@' }).email).toMatch(/valid email/);
    expect(validateContact({ ...valid, phone: 'call me' }).phone).toMatch(/valid phone/);
    expect(validateContact({ ...valid, message: 'hi' }).message).toMatch(/at least 10/);
    expect(validateContact({ ...valid, message: 'x'.repeat(4001) }).message).toMatch(/under 4000/);
    expect(validateContact({ ...valid, consent: false }).consent).toMatch(/agree/);
  });

  it('sends trimmed values, leaves out an empty phone and passes the honeypot through', () => {
    const payload = contactPayload({ ...valid, name: '  Asha Rao ', email: ' asha@example.com ', website: 'spam' });
    expect(payload).toEqual({
      name: 'Asha Rao',
      email: 'asha@example.com',
      phone: undefined,
      topic: 'PARTNERSHIP',
      message: valid.message,
      consent: true,
      website: 'spam'
    });
  });

  it('shows a success state with where the reply goes', () => {
    const html = render(<ContactSuccess email="asha@example.com" onAgain={vi.fn()} />);
    expect(html).toContain('role="status"');
    expect(html).toContain('your message is on its way');
    expect(html).toContain('asha@example.com');
    expect(html).toContain('Send another message');
  });
});

describe('contact page', () => {
  it('keeps the email address and booking support as other ways to reach us', () => {
    const html = render(<ContactPage />);
    expect(html).toContain('Send us a message');
    expect(html).toContain('mailto:');
    expect(html).toContain('href="/support"');
    expect(html).toContain('Contact booking support');
    expect(html).toContain('Bluemantrix Technologies');
  });

  it('gives staff a messages screen that reloads at its own address', () => {
    expect(isAppRoute('/admin/contact-messages')).toBe(true);
    expect(ADMIN_MENU.flatMap((g) => g.items).some((i) => i.to === '/admin/contact-messages')).toBe(true);
    const client = new QueryClient();
    client.setQueryData(['contact-messages', 'OPEN', 0], [
      { id: 3, name: 'Asha Rao', email: 'asha@example.com', phone: '+91 98765 43210', topic: 'PRIVACY', message: 'Please delete my data.',
        createdAt: '2026-12-01T10:00:00Z', emailed: 0, handledAt: null, handledBy: null }
    ]);
    const html = render(<ContactMessages />, client);
    expect(html).toContain('Contact messages');
    expect(html).toContain('Privacy and your data');
    expect(html).toContain('Please delete my data.');
    expect(html).toContain('Mark handled');
    expect(html).toContain('Not emailed (email is off)');
  });
});
