import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Exports all database records to a timestamped JSON backup file
 * before migrating from SQLite to PostgreSQL.
 */
async function main() {
  const prisma = new PrismaClient();
  try {
    const [
      users,
      accounts,
      sessions,
      verificationTokens,
      subscriptions,
      summaries,
      stripeWebhookEvents,
    ] = await Promise.all([
      prisma.user.findMany(),
      prisma.account.findMany(),
      prisma.session.findMany(),
      prisma.verificationToken.findMany(),
      prisma.subscription.findMany(),
      prisma.summary.findMany(),
      prisma.stripeWebhookEvent.findMany(),
    ]);

    const backup = {
      exportedAt: new Date().toISOString(),
      counts: {
        users: users.length,
        accounts: accounts.length,
        sessions: sessions.length,
        verificationTokens: verificationTokens.length,
        subscriptions: subscriptions.length,
        summaries: summaries.length,
        stripeWebhookEvents: stripeWebhookEvents.length,
      },
      data: {
        users,
        accounts,
        sessions,
        verificationTokens,
        subscriptions,
        summaries,
        stripeWebhookEvents,
      },
    };

    const outDir = path.resolve(process.cwd(), 'backups');
    fs.mkdirSync(outDir, { recursive: true });
    const outFile = path.join(
      outDir,
      `briefify-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    );
    fs.writeFileSync(outFile, JSON.stringify(backup, null, 2), 'utf8');
    console.log('Backup exported successfully:', outFile);
    console.log('Counts:', backup.counts);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Backup failed:', err);
  process.exit(1);
});
