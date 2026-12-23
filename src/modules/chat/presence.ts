const connections = new Map<string, number>();

export function markOnline(userId: string): void {
  connections.set(userId, (connections.get(userId) ?? 0) + 1);
}

export function markOffline(userId: string): void {
  const current = connections.get(userId) ?? 0;
  if (current <= 1) {
    connections.delete(userId);
  } else {
    connections.set(userId, current - 1);
  }
}

export function isOnline(userId: string): boolean {
  return connections.has(userId);
}

export function onlineUserIds(): string[] {
  return [...connections.keys()];
}
