import { AuthForm } from "@/components/auth-form";

export const instant = false;

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <main className="flex min-h-screen items-center justify-center p-4"><AuthForm kind="signup" token={typeof token === "string" ? token : ""} /></main>;
}
