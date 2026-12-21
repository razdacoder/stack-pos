import { Inject, Injectable } from '@nestjs/common';
import type { ComponentStatus } from '@stackpos/core';
import { z } from 'zod';
import { ENV } from '../config/env.module.js';
import type { Env } from '../config/env.js';

const workerHealthSchema = z.object({ status: z.literal('ok'), version: z.string() });

/**
 * HTTP client for the stateless Rust worker (spec 0001, Worker contract).
 * Every call carries `Authorization: Bearer <WORKER_TOKEN>`. Job runs arrive with feature 21.
 */
@Injectable()
export class WorkerClient {
  constructor(@Inject(ENV) private readonly env: Env) {}

  async health(timeoutMs = 2000): Promise<ComponentStatus> {
    try {
      const response = await fetch(new URL('/healthz', this.env.WORKER_URL), {
        headers: { authorization: `Bearer ${this.env.WORKER_TOKEN}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        return { status: 'down', detail: `worker answered HTTP ${response.status}` };
      }
      const body = workerHealthSchema.parse(await response.json());
      return { status: 'up', version: body.version };
    } catch (error) {
      return { status: 'down', detail: error instanceof Error ? error.message : String(error) };
    }
  }
}
