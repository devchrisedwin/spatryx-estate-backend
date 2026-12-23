import { checkDatabaseConnection } from '../../database/prisma.js';

export interface LivenessResult {
  status: 'ok';
  uptimeSeconds: number;
  timestamp: string;
  version: string;
}

export interface ReadinessResult {
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  timestamp: string;
  version: string;
  checks: {
    database: 'up' | 'down';
  };
}

const version = process.env['npm_package_version'] ?? '0.1.0';

export function getLiveness(): LivenessResult {
  return {
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    version,
  };
}

export async function getReadiness(): Promise<ReadinessResult> {
  const databaseUp = await checkDatabaseConnection();
  return {
    status: databaseUp ? 'ok' : 'degraded',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    version,
    checks: {
      database: databaseUp ? 'up' : 'down',
    },
  };
}
