export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-muted/30 p-6">
      <div className="w-full max-w-sm space-y-4 rounded-xl border bg-card p-6">
        {children}
      </div>
    </div>
  );
}
