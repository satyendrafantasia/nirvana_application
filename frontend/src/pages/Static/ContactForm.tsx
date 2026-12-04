import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import Button from '../../components/common/Button';

export const CONTACT_TOPICS = [
  ['GENERAL', 'General enquiry'],
  ['PRIVACY', 'Privacy and your data'],
  ['PARTNERSHIP', 'Partnership / list your spa'],
  ['BOOKING', 'Help with a booking'],
  ['OTHER', 'Something else']
] as const;

export type ContactTopic = (typeof CONTACT_TOPICS)[number][0];

export type ContactFields = { name: string; email: string; phone: string; topic: ContactTopic | ''; message: string; consent: boolean; website: string };
type Errors = Partial<Record<'name' | 'email' | 'phone' | 'topic' | 'message' | 'consent', string>>;

const EMPTY: ContactFields = { name: '', email: '', phone: '', topic: '', message: '', consent: false, website: '' };
export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 4000;

export function validateContact(f: ContactFields): Errors {
  const e: Errors = {};
  if (!f.name.trim()) e.name = 'Enter your name.';
  else if (f.name.trim().length > 120) e.name = 'Keep your name under 120 characters.';
  if (!f.email.trim()) e.email = 'Enter your email so we can reply.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'Enter a valid email address, like name@example.com.';
  if (f.phone.trim() && !/^[0-9+()\-\s]{6,30}$/.test(f.phone.trim())) e.phone = 'Enter a valid phone number, or leave it empty.';
  if (!f.topic) e.topic = 'Choose what your message is about.';
  if (f.message.trim().length < MESSAGE_MIN) e.message = `Tell us a little more (at least ${MESSAGE_MIN} characters).`;
  else if (f.message.trim().length > MESSAGE_MAX) e.message = `Keep your message under ${MESSAGE_MAX} characters.`;
  if (!f.consent) e.consent = 'Please agree so we can use your details to reply.';
  return e;
}

/** What the server receives. The honeypot goes along unchanged so the server can spot bots. */
export const contactPayload = (f: ContactFields) => ({
  name: f.name.trim(),
  email: f.email.trim(),
  phone: f.phone.trim() || undefined,
  topic: f.topic,
  message: f.message.trim(),
  consent: f.consent,
  website: f.website
});

export function ContactSuccess({ email, onAgain }: { email: string; onAgain: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // The card is shorter than the form it replaces: bring it into view and move focus to it.
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'center' });
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={ref} tabIndex={-1} className="contact-success" role="status" aria-live="polite">
      <span aria-hidden="true" className="contact-success-mark">✓</span>
      <h2>Thank you, your message is on its way.</h2>
      <p>
        We read every message and usually reply within one working day to <strong>{email}</strong>. If it is about an
        appointment happening soon, <Link className="about-link" to="/support">open a booking support case</Link> too.
      </p>
      <Button variant="secondary" onClick={onAgain}>
        Send another message
      </Button>
    </div>
  );
}

const ORDER: (keyof Errors)[] = ['name', 'email', 'phone', 'topic', 'message', 'consent'];

/** The Contact us form. Messages are stored and the team is told by email; booking problems go to support. */
export default function ContactForm() {
  const [fields, setFields] = useState<ContactFields>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [sentTo, setSentTo] = useState('');
  const formRef = useRef<HTMLFormElement>(null);

  const send = useMutation({
    mutationFn: async (f: ContactFields) => client.post('/api/public/contact/messages', contactPayload(f)),
    onSuccess: (_, f) => {
      setSentTo(f.email.trim());
      setFields(EMPTY);
    }
  });

  const set = <K extends keyof ContactFields>(key: K, value: ContactFields[K]) => {
    setFields((f) => ({ ...f, [key]: value }));
    if (errors[key as keyof Errors]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateContact(fields);
    setErrors(found);
    const first = ORDER.find((k) => found[k]);
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    send.mutate(fields);
  };

  if (sentTo) {
    return (
      <ContactSuccess
        email={sentTo}
        onAgain={() => {
          send.reset();
          setSentTo('');
        }}
      />
    );
  }

  const field = (key: keyof Errors) => ({
    id: `contact-${key}`,
    name: key,
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `contact-${key}-error` : undefined
  });
  const problem = (key: keyof Errors) =>
    errors[key] ? (
      <p id={`contact-${key}-error`} className="contact-error">
        {errors[key]}
      </p>
    ) : null;
  const count = fields.message.trim().length;

  return (
    <form ref={formRef} className="contact-form" noValidate onSubmit={submit} aria-labelledby="contact-form-title">
      <h2 id="contact-form-title">Send us a message</h2>
      <p className="contact-hint">Fields marked * are required.</p>
      <div className="contact-row">
        <div className="contact-field">
          <label htmlFor="contact-name">Your name *</label>
          <input {...field('name')} autoComplete="name" maxLength={120} value={fields.name} onChange={(e) => set('name', e.target.value)} />
          {problem('name')}
        </div>
        <div className="contact-field">
          <label htmlFor="contact-email">Email *</label>
          <input {...field('email')} type="email" autoComplete="email" maxLength={320} value={fields.email} onChange={(e) => set('email', e.target.value)} />
          {problem('email')}
        </div>
      </div>
      <div className="contact-row">
        <div className="contact-field">
          <label htmlFor="contact-phone">
            Phone <span className="contact-optional">(optional)</span>
          </label>
          <input {...field('phone')} type="tel" autoComplete="tel" inputMode="tel" maxLength={30} value={fields.phone} onChange={(e) => set('phone', e.target.value)} />
          {problem('phone')}
        </div>
        <div className="contact-field">
          <label htmlFor="contact-topic">Topic *</label>
          <select {...field('topic')} value={fields.topic} onChange={(e) => set('topic', e.target.value as ContactTopic)}>
            <option value="">Choose a topic</option>
            {CONTACT_TOPICS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          {problem('topic')}
        </div>
      </div>
      {fields.topic === 'BOOKING' && (
        <p className="contact-note">
          For a quicker answer about an appointment, payment or refund, <Link className="about-link" to="/support">open a booking support case</Link> with your booking reference.
        </p>
      )}
      <div className="contact-field">
        <label htmlFor="contact-message">Message *</label>
        <textarea {...field('message')} rows={6} maxLength={MESSAGE_MAX} value={fields.message} onChange={(e) => set('message', e.target.value)} />
        <div className="contact-field-foot">
          {problem('message') || <span />}
          <span className="contact-count" aria-hidden="true">
            {count}/{MESSAGE_MAX}
          </span>
        </div>
      </div>
      {/* A trap for bots: hidden from people and from screen readers. */}
      <div className="contact-trap" aria-hidden="true">
        <label htmlFor="contact-website">Website</label>
        <input id="contact-website" name="website" tabIndex={-1} autoComplete="off" value={fields.website} onChange={(e) => set('website', e.target.value)} />
      </div>
      <div className="contact-field">
        <label className="contact-consent" htmlFor="contact-consent">
          <input {...field('consent')} type="checkbox" checked={fields.consent} onChange={(e) => set('consent', e.target.checked)} />
          <span>
            I agree that Nirvana Wellness may use these details to reply to my message, as described in the{' '}
            <Link className="about-link" to="/privacy">privacy policy</Link>. *
          </span>
        </label>
        {problem('consent')}
      </div>
      {send.isError && (
        <p role="alert" className="contact-error contact-send-error">
          {errorMessage(send.error)}
        </p>
      )}
      <div className="contact-submit">
        <Button type="submit" size="lg" disabled={send.isPending}>
          {send.isPending ? 'Sending…' : 'Send message'}
        </Button>
      </div>
    </form>
  );
}
