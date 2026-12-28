import { authErrorCodes, type SignIn } from '@stackpos/core';
import { Banner, Button, Heading, Text, TextInput, VStack } from '@stackpos/ui';
import { useState, type SubmitEvent } from 'react';
import type { ApiAnswer, ApiRefusal } from '../server/answer';
import { EntryLayout } from '../shared/EntryLayout';

/** Plain words for each refusal of a sign in. */
export function signInRefusal({ code, message }: ApiRefusal): string {
  switch (code) {
    case authErrorCodes.credentialsInvalid:
      return 'This email and password do not match.';
    case 'too_many_requests':
      return 'Too many tries. Wait a few minutes, then try again.';
    case 'unreachable':
      return 'The server did not answer. Check your connection and try again.';
    default:
      return message;
  }
}

/** The owner's way into the dashboard (spec 0009, AC-5). `onSignedIn` opens the page they came for. */
export function SignInPage({
  signIn,
  onSignedIn,
}: {
  signIn: (credentials: SignIn) => Promise<ApiAnswer<unknown>>;
  onSignedIn: () => Promise<void>;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const isMissing = email.trim() === '' || password === '';
    setMissing(isMissing);
    if (isMissing) return;
    setBusy(true);
    setRefusal(null);
    const answer = await signIn({ email, password });
    if (answer.ok) await onSignedIn();
    else {
      setPassword('');
      setRefusal(signInRefusal(answer));
    }
    setBusy(false);
  }

  const needed = (empty: boolean, message: string) =>
    missing && empty ? { status: { type: 'error' as const, message } } : {};
  return (
    <EntryLayout
      side={
        <VStack gap={2}>
          <Text weight="semibold">Your back office</Text>
          <Text as="p" color="secondary">
            Products, staff, tills and every sale, in one place. Cashiers do not sign in here: they use their PIN on the
            till.
          </Text>
        </VStack>
      }
    >
      <VStack gap={1}>
        <Heading level={1}>Sign in</Heading>
        <Text as="p" color="secondary">
          Use the email and password you chose when the shop was set up.
        </Text>
      </VStack>
      {refusal && <Banner status="error" title={refusal} />}
      <form onSubmit={(event) => void submit(event)} noValidate className="w-full max-w-md">
        <VStack gap={4}>
          <TextInput
            label="Email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={setEmail}
            isRequired
            {...needed(email.trim() === '', 'Enter your email.')}
          />
          <TextInput
            label="Password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
            isRequired
            {...needed(password === '', 'Enter your password.')}
          />
          <Button label="Sign in" type="submit" variant="primary" size="lg" isLoading={busy} />
          <Text as="p" color="secondary" size="sm">
            Forgot your password? Whoever looks after your server can set a new one there. There is no email link yet.
          </Text>
        </VStack>
      </form>
    </EntryLayout>
  );
}
