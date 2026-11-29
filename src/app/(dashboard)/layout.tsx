import Link from "next/link";
import { Suspense } from "react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { requireUser } from "@/lib/auth-guard";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh">
      <Suspense fallback={<div className="h-14 border-b" />}>
        <DashboardNav />
      </Suspense>
      <main className="mx-auto w-full max-w-[1600px] p-6">{children}</main>
    </div>
  );
}

async function DashboardNav() {
  const user = await requireUser();
  return (
    <header className="flex h-14 items-center justify-between border-b px-6">
      <Link href="/notebooks" className="font-semibold">
        Nakama
      </Link>
      <div className="flex items-center gap-3 text-sm">
        <span className="text-muted-foreground">{user.email}</span>
        <SignOutButton />
      </div>
    </header>
  );
}
