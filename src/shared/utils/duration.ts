const UNIT_MS: Record<string, number> = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

/** Parse strings like "15m", "30d", "12h" into milliseconds. */
export function parseDurationMs(input: string, fallbackMs: number): number {
  const match = /^(\d+)\s*([smhdw])$/i.exec(input.trim());
  if (!match) {
    const numeric = Number(input);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : fallbackMs;
  }
  const value = Number(match[1]);
  const unit = (match[2] ?? 's').toLowerCase();
  return value * (UNIT_MS[unit] ?? 1_000);
}
