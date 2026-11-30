import { AuthForm } from "@/components/auth-form";

export const instant = false;

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  return <main className="flex min-h-screen items-center justify-center p-4"><AuthForm kind="reset" token={typeof token === "string" ? token : ""} invalid={Boolean(error)} /></main>;
}
