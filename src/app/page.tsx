import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { SignOutButton } from "@/components/sign-out-button";

export const instant = false;

export default async function Home() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/sign-in");
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4">
      <h1 className="text-3xl font-semibold">Finance</h1>
      <p>Welcome, {session.user.name}.</p>
      {session.user.isAdmin && <Button asChild><Link href="/invite">Invite a user</Link></Button>}
      <SignOutButton />
    </main>
  );
}
