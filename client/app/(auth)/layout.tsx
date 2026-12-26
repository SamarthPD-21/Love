export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-svh flex items-center justify-center bg-time-morning">
      <div className="w-full max-w-md px-4 py-6">
        {children}
      </div>
    </div>
  );
}
