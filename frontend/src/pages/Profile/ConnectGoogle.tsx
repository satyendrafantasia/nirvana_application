import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Account } from '../../api/accountApi';
import { requestOtp } from '../../api/authApi';
import { sendEmailLink } from '../../api/emailLinks';
import { isAxiosError } from 'axios';
import client, { errorMessage } from '../../api/client';
import { useGoogleAuth } from '../../api/googleAuth';
import { otpBody, usePhoneCode } from '../../api/phoneCodes';
import Button from '../../components/common/Button';
import Input from '../../components/common/Input';

export default function ConnectGoogle({ account }: { account: Account }) {
  const google = useGoogleAuth();
  const qc = useQueryClient();
  const key = ['google-link', account.id];
  const status = useQuery({
    queryKey: key,
    queryFn: async () =>
      (
        await client.get<{ customer: boolean; email: string | null; recentEmailLink: boolean }>(
          '/api/me/account/google'
        )
      ).data
  });
  const phone = usePhoneCode();
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [proof, setProof] = useState('');
  const [linkSent, setLinkSent] = useState(false);
  const ready = !!proof || !!status.data?.recentEmailLink;
  const mobile = account.phoneVerified && account.phone;
  const email = account.emailVerified && account.email;
  const action = useMutation({
    mutationFn: async () => {
      if (ready) {
        const idToken = await google.data!();
        const { data } = await client.post('/api/me/account/google', {
          idToken,
          loginToken: proof || undefined
        });
        qc.setQueryData(key, data);
        setProof('');
      } else if (challenge) {
        const { data } = await client.post('/api/auth/login/otp/verify', {
          verificationId: challenge,
          ...otpBody(await phone.proof(code))
        });
        setProof(data.loginToken);
        setCode('');
      } else if (email) {
        await sendEmailLink(email, 'connect-google', '/me/settings?section=security');
        setLinkSent(true);
      } else {
        if (!mobile) throw new Error('Verify an account contact before connecting Google.');
        const result = await requestOtp({ phoneNumber: mobile });
        await phone.start(mobile);
        setChallenge(result.verificationId);
      }
    },
    onError: async (error) => {
      if (isAxiosError(error) && error.response?.status === 428) {
        setLinkSent(false);
        await status.refetch();
      }
    }
  });
  if (!google.data || !status.data?.customer) return null;
  return (
    <section className="card space-y-3 p-6">
      <h2 className="text-xl font-semibold">Sign-in methods</h2>
      {status.data.email ? (
        <p>Google connected as {status.data.email}</p>
      ) : (
        <>
          <p aria-live="polite">
            {ready
              ? 'Choose the Google account you want to use for Nirvana.'
              : linkSent
                ? `Open the verification link sent to ${email} in this browser, then choose your Google account.`
                : challenge
                  ? 'Enter the verification code sent to your account contact.'
                  : email
                    ? `Verify ${email} by email link to connect Google to this account.`
                    : 'Verify your mobile number to connect Google to this account.'}
          </p>
          {challenge && !ready && (
            <Input
              label="Verification code"
              value={code}
              inputMode="numeric"
              autoComplete="one-time-code"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          )}
          <Button
            type="button"
            disabled={action.isPending || (!!challenge && !ready && code.length !== 6)}
            onClick={() => action.mutate()}
          >
            {ready
              ? 'Choose Google account'
              : challenge
                ? 'Verify code'
                : linkSent
                  ? 'Resend verification link'
                  : 'Connect Google'}
          </Button>
          {challenge && (
            <Button
              variant="ghost"
              disabled={action.isPending}
              onClick={() => {
                phone.reset();
                setChallenge('');
                setCode('');
                setProof('');
                action.reset();
              }}
            >
              Start over
            </Button>
          )}
          {action.isError && <p role="alert">{errorMessage(action.error)}</p>}
        </>
      )}
      <div ref={phone.slot} />
    </section>
  );
}
