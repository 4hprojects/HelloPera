import Link from 'next/link';
import { cookies } from 'next/headers';
import { PrivacyProvider } from '@/components/privacy/privacy-provider';
import { PRIVACY_COOKIE, privacyFromCookie } from '@/lib/privacy';
import { createClient } from '@/lib/supabase/server';
import { MobileNav } from '@/components/navigation/mobile-nav';
import { Sidebar } from '@/components/navigation/sidebar';
import { TopBar } from '@/components/layout/top-bar';
import { LogoutButton } from '@/components/auth/logout-button';
import { requireUser } from '@/lib/auth/guards';
import {
  adminEntry,
  appNav,
  mobileMoreNav,
  mobileNav,
  withFlags,
} from '@/lib/constants/navigation';
import { isFlagEnabled } from '@/services/plan.service';
import { unreadCount } from '@/services/notification.service';
import { getEffectivePlan } from '@/services/plan.service';

/**
 * Authenticated shell.
 *
 * requireUser() runs here rather than in each page, so a new route under this
 * group is protected by existing — the failure mode of per-page guards is a
 * page that simply forgets.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, profile } = await requireUser();

  // §20 — the bell counts unread notifications. If the count cannot be read,
  // the bar renders without a badge rather than taking the whole shell down.
  const supabase = await createClient();
  const { data: deletion } = await supabase
    .from('account_deletions')
    .select('stage')
    .eq('user_id', user.id)
    .maybeSingle();
  const unread = await unreadCount().catch(() => 0);

  // PHASE-09 — the plan line was hardcoded 'Free plan'. It now resolves, and
  // falls back to Free if resolution fails, which is the same answer §53 asks
  // for everywhere else.
  const effective = await getEffectivePlan(user.id).catch(() => null);
  const planLabel = effective ? `${effective.plan.name} plan` : 'Free plan';

  // HP-053 — read here so the first paint is already masked.
  const privacyHidden = privacyFromCookie((await cookies()).get(PRIVACY_COOKIE)?.value);

  const [mainNav, moreNav] = await Promise.all([
    withFlags(appNav, isFlagEnabled),
    withFlags(mobileMoreNav, isFlagEnabled),
  ]);
  const navItems = profile.role === 'admin' ? [...mainNav, adminEntry] : mainNav;
  const navUser = {
    name: profile.full_name,
    email: profile.email ?? '',
    plan: planLabel,
    href: '/settings/plan',
  };
  const logout = (
    <LogoutButton className="h-10 w-full rounded-[var(--radius-hp)] text-sm font-medium text-nav-muted hover:bg-nav-raised hover:text-nav-text" />
  );

  return (
    <PrivacyProvider initialHidden={privacyHidden}>
      <div className="flex min-h-dvh">
        <Sidebar items={navItems} user={navUser} footer={logout} />

        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar
            user={{ name: profile.full_name, email: profile.email ?? '' }}
            unreadCount={unread}
            nav={{ items: navItems, user: navUser, footer: logout }}
          />
          <main id="main" className="flex-1 px-4 pb-24 pt-5 sm:px-6 lg:pb-10">
            {deletion && (
              <div role="alert" className="mb-4 rounded border border-warning p-4">
                Account deletion is in progress. Financial records are read-only and some
                files may already be removed.{' '}
                <Link className="underline" href="/settings/delete">
                  Resume deletion
                </Link>
              </div>
            )}
            {children}
          </main>
        </div>

        <MobileNav
          items={mobileNav}
          moreItems={profile.role === 'admin' ? [...moreNav, adminEntry] : moreNav}
        />
      </div>
    </PrivacyProvider>
  );
}
