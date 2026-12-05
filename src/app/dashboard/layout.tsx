import Link from 'next/link';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/auth';
import { getUserSubscription, isSubscriptionActive } from '@/lib/subscription';
import { DashboardNav } from '@/components/DashboardNav';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    redirect('/login');
  }

  const subscription = await getUserSubscription(session.user.id);
  const isPro = isSubscriptionActive(subscription);
  const hasStripeCustomer = Boolean(subscription?.stripeCustomerId);

  return (
    <div style={{ display: 'flex', minHeight: '100vh', flexDirection: 'column' }}>
      <header
        style={{
          padding: '1rem 1.5rem',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem',
          flexWrap: 'wrap',
          background: 'var(--bg-glass)',
          backdropFilter: 'var(--blur-glass)',
        }}
      >
        <Link href="/" style={{ fontSize: '1.5rem', fontWeight: 'bold' }}>
          Briefify
        </Link>
        <DashboardNav
          userName={session.user.name}
          isPro={isPro}
          hasStripeCustomer={hasStripeCustomer}
        />
      </header>
      <main style={{ flex: 1, padding: '2rem 1rem', display: 'flex', justifyContent: 'center' }}>
        {children}
      </main>
    </div>
  );
}
