import Link from "next/link";
import { Suspense } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { requireUser } from "@/server/auth/guard";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh">
      <DashboardNav />
      <main className="mx-auto w-full max-w-[1600px] p-6">{children}</main>
    </div>
  );
}

function DashboardNav() {
  return (
    <header className="flex h-14 items-center justify-between border-b px-6">
      <Link href="/notebooks" className="font-semibold">
        Nakama
      </Link>
      <div className="flex items-center gap-3 text-sm">
        <Suspense
          fallback={
            <span
              className="inline-block h-4 w-40 rounded bg-muted"
              aria-hidden
            />
          }
        >
          <UserEmail />
        </Suspense>
        <SignOutButton />
      </div>
    </header>
  );
}

async function UserEmail() {
  const user = await requireUser();
  return <span className="text-muted-foreground">{user.email}</span>;
}
