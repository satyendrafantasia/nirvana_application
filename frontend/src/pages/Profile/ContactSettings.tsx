import { FormEvent, useEffect, useState } from 'react';
import axios from 'axios';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type { Account } from '../../api/accountApi';
import client, { errorMessage } from '../../api/client';
import { sendEmailLink } from '../../api/emailLinks';
import { useGoogleAuth } from '../../api/googleAuth';
import { toE164, usePhoneCode, usePhoneCodeMode } from '../../api/phoneCodes';
import { useAuth } from '../../hooks/useAuth';
import Input from '../../components/common/Input';
import Button from '../../components/common/Button';

type Kind = 'email' | 'phone';
const endpoint = '/api/me/account/contacts';

export default function ContactSettings({ account, googleEmail, onChanged }: {
  account: Account; googleEmail?: string; onChanged: (kind: Kind) => void
}) {
  const [kind, setKind] = useState<Kind>();
  const [value, setValue] = useState('');
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [googleProofNeeded, setGoogleProofNeeded] = useState(false);
  const phone = usePhoneCode();
  const phoneMode = usePhoneCodeMode();
  const google = useGoogleAuth();
  const cache = useQueryClient();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const resetPhone = phone.reset;
  useEffect(() => () => resetPhone(), [resetPhone]);

  const action = useMutation({
    mutationFn: async (choice: Kind | 'google') => {
      if (choice === 'google') {
        if (googleProofNeeded && !google.data) throw new Error('Google sign-in is unavailable. You can verify an email address by link.');
        const idToken = googleProofNeeded ? await google.data!() : undefined;
        try { await client.post(endpoint + '/google', { idToken }); }
        catch (e) {
          if (!idToken && axios.isAxiosError(e) && e.response?.status === 428) {
            setGoogleProofNeeded(true);
            setMessage('Confirm your connected Google account to save its email.');
            return;
          }
          throw e;
        }
      } else if (!challenge) {
        const destination = choice === 'phone' ? toE164(value) : value.trim();
        if (!destination) throw new Error('Enter a valid ' + (choice === 'phone' ? 'mobile number.' : 'email address.'));
        if (choice === 'phone' && (!phoneMode || phoneMode === 'OFF')) throw new Error('Phone verification is unavailable right now.');
        const { data } = await client.post<{requestId: string}>(endpoint, {
          channel: choice.toUpperCase(), [choice]: destination
        });
        if (choice === 'email') await sendEmailLink(destination, 'contact-email', '/me/settings', data.requestId);
        else await phone.start(destination);
        setChallenge(data.requestId);
        setMessage(choice === 'email' ? 'Open the link in this browser within 10 minutes to save your email.' : 'Enter the code sent to ' + destination + '.');
        return;
      } else {
        await client.post(endpoint + '/' + challenge + '/verify', await phone.proof(code));
      }
      onChanged(choice === 'phone' ? 'phone' : 'email');
      await cache.invalidateQueries({ queryKey: ['account'] });
      setKind(undefined);
      setChallenge('');
      setGoogleProofNeeded(false);
      setMessage(choice === 'phone' ? 'Mobile number verified and saved.' : 'Email verified and saved.');
    }
  });
  function edit(next?: Kind) {
    action.reset(); phone.reset(); setKind(next); setValue(''); setChallenge(''); setCode(''); setMessage(''); setGoogleProofNeeded(false);
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (kind && !action.isPending) action.mutate(kind);
  }
  const status = axios.isAxiosError(action.error) ? action.error.response?.status : undefined;
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-3">
      {googleEmail && <Button variant="secondary" disabled={action.isPending} onClick={() => action.mutate('google')}>
        {googleProofNeeded ? 'Confirm with Google' : 'Use my Google email'}
      </Button>}
      <Button variant="secondary" disabled={action.isPending} onClick={() => edit('email')}>{account.email ? 'Change email' : 'Add email'}</Button>
      <Button variant="secondary" disabled={action.isPending} onClick={() => edit('phone')}>{account.phone ? 'Change mobile number' : 'Add a phone number'}</Button>
    </div>
    {kind && <form className="space-y-3 rounded-2xl border p-4" onSubmit={submit}>
      <Input required label={kind === 'email' ? 'New contact email' : 'New mobile number'} type={kind === 'email' ? 'email' : 'tel'}
        autoComplete={kind === 'email' ? 'email' : 'tel'} value={value} disabled={!!challenge || action.isPending} onChange={e => setValue(e.target.value)} />
      {kind === 'phone' && challenge && <Input required label="Verification code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
        value={code} onChange={e => setCode(e.target.value)} />}
      <div className="flex flex-wrap gap-3">
        {!(kind === 'email' && challenge) && <Button type="submit" disabled={action.isPending}>{action.isPending ? 'Please wait…' : challenge ? 'Verify and save number' :
          kind === 'email' ? 'Send verification link' : 'Send verification code'}</Button>}
        {challenge && <Button type="button" variant="secondary" disabled={action.isPending}
          onClick={() => { phone.reset(); setChallenge(''); setCode(''); setMessage(''); action.reset(); }}>Start again</Button>}
        <Button type="button" variant="secondary" disabled={action.isPending} onClick={() => edit()}>Close</Button>
      </div>
    </form>}
    <div ref={phone.slot} />
    {message && <p role="status">{message}</p>}
    {action.isError && <div role="alert">{status === 403 && googleProofNeeded
      ? 'Choose the Google account already linked to this profile.' : errorMessage(action.error)}{' '}
      {status === 428 && <Button variant="secondary" onClick={() => { logout(); navigate('/auth/login?redirect=%2Fme%2Fsettings'); }}>Sign in again</Button>}
      {(status === 403 || status === 409 || status === 428) && <Link className="underline" to="/support">Get help</Link>}
    </div>}
  </div>;
}
