"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";

export function SignOutButton() {
  const router = useRouter();
  const [error, setError] = useState("");
  return <div>
    <Button variant="outline" onClick={async () => {
      try {
        const result = await authClient.signOut();
        if (result.error) setError("Unable to sign out. Please try again.");
        else { router.push("/sign-in"); router.refresh(); }
      } catch (err) {
        console.error("Sign out failed:", err);
        setError("Unable to sign out. Please try again.");
      }
    }}>Sign out</Button>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
