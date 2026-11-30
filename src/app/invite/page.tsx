import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth-form";
import { auth } from "@/lib/auth";

export const instant = false;

export default async function InvitePage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/sign-in");
  if (!session.user.isAdmin) redirect("/");
  return <main className="flex min-h-screen items-center justify-center p-4"><AuthForm kind="invite" /></main>;
}
