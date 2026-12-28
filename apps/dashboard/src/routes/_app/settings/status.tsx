import { statusControllerStatusV1 } from '@stackpos/api-client';
import { systemStatusSchema, type ComponentStatus } from '@stackpos/core';
import { Heading, Text, VStack } from '@stackpos/ui';
import { createFileRoute } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { apiForRequest } from '../../../server/api';

const getSystemStatus = createServerFn({ method: 'GET' }).handler(async () => {
  const { data, error, response } = await statusControllerStatusV1({ client: apiForRequest() });
  if (error || !data) {
    return { ok: false as const, detail: `API answered ${response?.status ?? 'nothing'}` };
  }
  return { ok: true as const, status: systemStatusSchema.parse(data) };
});

export const Route = createFileRoute('/_app/settings/status')({
  head: () => ({ meta: [{ title: 'Status · Stackpos' }] }),
  loader: () => getSystemStatus().catch((reason: unknown) => ({ ok: false as const, detail: String(reason) })),
  component: StatusPage,
});

function StatusPage() {
  const result = Route.useLoaderData();

  return (
    <VStack padding={6} className="w-full max-w-xl">
      <Heading level={1}>Status</Heading>
      <Text as="p" color="secondary">
        The parts of your server, and whether each one is running.
      </Text>
      {result.ok ? (
        <ul className="mt-6 divide-y divide-border rounded-lg border border-border bg-surface">
          <StatusRow name="API" status={result.status.api} />
          <StatusRow name="Database" status={result.status.database} />
          <StatusRow name="Worker" status={result.status.worker} />
        </ul>
      ) : (
        <p className="mt-6 rounded-lg border border-error bg-error-muted p-4 text-sm text-on-error-muted">
          Cannot reach the API: {result.detail}
        </p>
      )}
    </VStack>
  );
}

function StatusRow({ name, status }: { name: string; status: ComponentStatus }) {
  const up = status.status === 'up';
  return (
    <li className="flex items-center justify-between px-4 py-3">
      <span className="font-medium">{name}</span>
      <span className={up ? 'text-sm text-success' : 'text-sm text-error'}>
        {up ? `up${status.version ? ` · ${status.version}` : ''}` : `down${status.detail ? ` · ${status.detail}` : ''}`}
      </span>
    </li>
  );
}
