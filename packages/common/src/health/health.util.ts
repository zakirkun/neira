import type { HealthCheckPayload, HealthDependencyStatus, ServiceName } from '@neira/contracts';

export type ReadinessProbe = () => Promise<HealthDependencyStatus>;

export async function runReadinessChecks(
  service: ServiceName,
  probes: Record<string, ReadinessProbe>,
): Promise<{ statusCode: number; payload: HealthCheckPayload }> {
  const entries = await Promise.all(
    Object.entries(probes).map(async ([name, probe]) => {
      const started = Date.now();
      try {
        const result = await probe();
        return [name, { ...result, latencyMs: result.latencyMs ?? Date.now() - started }] as const;
      } catch (err) {
        return [
          name,
          {
            status: 'down' as const,
            latencyMs: Date.now() - started,
            message: err instanceof Error ? err.message : 'Probe failed',
          },
        ] as const;
      }
    }),
  );

  const dependencies = Object.fromEntries(entries);
  const allUp = Object.values(dependencies).every((dep) => dep.status === 'up');

  return {
    statusCode: allUp ? 200 : 503,
    payload: {
      service,
      status: allUp ? 'ok' : 'degraded',
      uptimeSec: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      dependencies,
    },
  };
}

export function buildLivenessPayload(service: ServiceName): HealthCheckPayload {
  return {
    service,
    status: 'ok',
    uptimeSec: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  };
}
