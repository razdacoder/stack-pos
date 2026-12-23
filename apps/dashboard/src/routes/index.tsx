import { statusControllerStatusV1 } from '@stackpos/api-client';
import { systemStatusSchema, type ComponentStatus } from '@stackpos/core';
import { Heading, Text } from '@stackpos/ui';
import { createFileRoute } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { apiForRequest } from '../server/api';

const getSystemStatus = createServerFn({ method: 'GET' }).handler(async () => {
  const { data, error, response } = await statusControllerStatusV1({ client: apiForRequest() });
  if (error || !data) {
    return { ok: false as const, detail: `API answered ${response?.status ?? 'nothing'}` };
  }
  return { ok: true as const, status: systemStatusSchema.parse(data) };
});

export const Route = createFileRoute('/')({
  loader: () => getSystemStatus().catch((reason: unknown) => ({ ok: false as const, detail: String(reason) })),
  component: StatusPage,
});

function StatusPage() {
  const result = Route.useLoaderData();

  return (
    <main className="mx-auto max-w-xl p-8">
      <Heading level={1}>Stackpos</Heading>
      <Text as="p" color="secondary">
        Deployment status
      </Text>
      {result.ok ? (
        <ul className="mt-6 divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
          <StatusRow name="API" status={result.status.api} />
          <StatusRow name="Database" status={result.status.database} />
          <StatusRow name="Worker" status={result.status.worker} />
        </ul>
      ) : (
        <p className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          Cannot reach the API: {result.detail}
        </p>
      )}
    </main>
  );
}

function StatusRow({ name, status }: { name: string; status: ComponentStatus }) {
  const up = status.status === 'up';
  return (
    <li className="flex items-center justify-between px-4 py-3">
      <span className="font-medium">{name}</span>
      <span className={up ? 'text-sm text-green-700' : 'text-sm text-red-700'}>
        {up ? `up${status.version ? ` · ${status.version}` : ''}` : `down${status.detail ? ` · ${status.detail}` : ''}`}
      </span>
    </li>
  );
}
