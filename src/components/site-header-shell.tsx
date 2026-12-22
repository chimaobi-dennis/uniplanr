import { Suspense } from "react";
import { SiteHeaderView } from "./site-header";
import { AccountMenu, AccountMenuSkeleton } from "./account/account-menu";

/** The marketing header. The account area reads the session, so it streams in behind a skeleton; the rest stays static. */
export function SiteHeader() {
  return (
    <SiteHeaderView
      account={<Suspense fallback={<AccountMenuSkeleton />}><AccountMenu variant="desktop" /></Suspense>}
      accountMobile={<Suspense fallback={null}><AccountMenu variant="mobile" /></Suspense>}
    />
  );
}
