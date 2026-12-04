import { showToast } from '../../components/common/Toast';
import { returnPath } from '../../auth/returnPath';
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { requestOtp, verifyOtp } from '../../api/authApi';
import { errorMessage } from '../../api/client';
import { toE164, usePhoneCode, usePhoneCodeMode } from '../../api/phoneCodes';
import { useAuth } from '../../hooks/useAuth';
import Button from '../../components/common/Button';
import Input from '../../components/common/Input';
import { sendEmailLink } from '../../api/emailLinks';
import ContactChoice, { ContactKind } from '../../components/common/ContactChoice';
export default function OtpVerification() {
  const mode = usePhoneCodeMode();
  const phone = usePhoneCode();
  // A claim invite passes the spa's listed mobile so the owner signs in with it.
  const [prefill] = useState(() => {
    try {
      return sessionStorage.getItem('nirvana_prefill_phone') || '';
    } catch {
      return '';
    }
  });
  const [kind, setKind] = useState<ContactKind>(prefill ? 'phone' : 'email');
  const [contact, setContact] = useState(prefill);
  const [sentTo, setSentTo] = useState('');
  const [otp, setOtp] = useState('');
  const [verificationId, setVerificationId] = useState(sessionStorage.getItem('nirvana_mfa') || '');
  const mfa = Boolean(sessionStorage.getItem('nirvana_mfa'));
  const firebaseMfa = mfa && sessionStorage.getItem('nirvana_mfa_firebase') === 'true';
  const mfaSms = useMutation({
    mutationFn: async () => {
      const number = toE164(contact);
      if (!number) throw new Error('Enter your registered mobile number with country code.');
      await phone.start(number);
      setSentTo(number);
      setOtp('');
    }
  });
  const { acceptAuth } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const request = useMutation({
    mutationFn: async () => {
      if (kind === 'phone') {
        const number = toE164(contact);
        if (!number) throw new Error('Enter a valid mobile number, for example 98765 43210.');
        const r = await requestOtp({ phoneNumber: number });
        await phone.start(number);
        return r;
      }
      phone.reset();
      await sendEmailLink(contact, 'login', returnPath(params.get('redirect'), '/me/bookings'));
      setSentTo(contact.trim());
    },
    onSuccess: (r) => {
      setOtp('');
      setVerificationId(r?.verificationId ?? '');
    }
  });
  const verify = useMutation({
    mutationFn: async () => verifyOtp(verificationId, await phone.proof(otp)),
    onSuccess: (r) => {
      try {
        sessionStorage.removeItem('nirvana_prefill_phone');
      } catch {
        /* storage unavailable */
      }
      acceptAuth(r);
      showToast('Verification complete. You’re signed in.', 'success');
      navigate(returnPath(params.get('redirect'), '/me/bookings'));
    }
  });
  return (
    <form
      className="card mx-auto my-10 max-w-md p-6 space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (firebaseMfa && !sentTo) mfaSms.mutate();
        else if (verificationId) verify.mutate();
        else if (contact.trim() && !request.isPending) request.mutate();
      }}
    >
      <h1 className="text-2xl font-bold">{mfa ? 'Verify your sign-in code' : 'Sign in by email link or mobile code'}</h1>
      {!mfa && (
        <>
          <ContactChoice
            mode={mode}
            kind={kind}
            onKind={(k) => {
              setKind(k);
              setVerificationId('');
            }}
            value={contact}
            onChange={setContact}
          />
          <Button
            type="button"
            disabled={!contact.trim() || request.isPending}
            onClick={() => request.mutate()}
          >
            {request.isPending ? 'Sending…' : kind === 'email' ? 'Send sign-in link' : verificationId ? 'Send a new code' : 'Send code'}
          </Button>
        </>
      )}
      {!mfa && sentTo && kind === 'email' && <p role="status">Open the sign-in link sent to {sentTo} to continue.</p>}
      <div ref={phone.slot} />
      {firebaseMfa && (
        <>
          <Input label="Registered mobile number" value={contact} type="tel" onChange={(e) => setContact(e.target.value)} />
          <Button type="button" onClick={() => mfaSms.mutate()} disabled={mfaSms.isPending || !contact.trim()}>
            {mfaSms.isPending ? 'Sending…' : sentTo ? 'Send a new code' : 'Send verification code'}
          </Button>
          {mfaSms.isError && <p role="alert">{errorMessage(mfaSms.error)}</p>}
        </>
      )}
      {verificationId && (!firebaseMfa || sentTo) && (
        <>
          <p>
            {mfa
              ? 'Enter the code sent to your registered contact.'
              : `Enter the code sent to ${kind === 'phone' ? toE164(contact) : contact.trim()}.`}
          </p>
          <Input
            label="Six-digit code"
            value={otp}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
          />
          <Button disabled={verify.isPending}>
            {verify.isPending ? 'Checking…' : 'Verify and sign in'}
          </Button>
        </>
      )}
      {(request.isError || verify.isError) && (
        <p role="alert">{errorMessage(request.error || verify.error)}</p>
      )}
    </form>
  );
}
