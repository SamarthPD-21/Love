import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { email, token } = await searchParams;
  return (
    <ResetPasswordForm
      email={typeof email === "string" ? email : ""}
      token={typeof token === "string" ? token : ""}
    />
  );
}
