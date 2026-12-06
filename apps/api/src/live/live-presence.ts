import type { Prisma } from '../generated/prisma/client.js';
import { secondsBetween } from './live-rules.js';

/**
 * Closes every open connection of a session at `at` (the session ended): their connected time is
 * added up and they are marked as gone. Runs in the caller's transaction.
 */
export async function closeOpenConnections(
  tx: Prisma.TransactionClient,
  liveSessionId: string,
  at: Date,
): Promise<void> {
  const open = await tx.liveSessionParticipant.findMany({
    where: { liveSessionId, activeSince: { not: null } },
  });
  for (const p of open) {
    await tx.liveSessionParticipant.update({
      where: { id: p.id },
      data: {
        totalSeconds: p.totalSeconds + secondsBetween(p.activeSince!, at),
        activeSid: null,
        activeSince: null,
        lastLeftAt: at,
      },
    });
  }
}
