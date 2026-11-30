"use server";

import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { hashInvitationToken, sendInvitation } from "@/lib/invitations";
import { prisma } from "@/lib/prisma";

export type FormState = { error?: string; success?: string };

export async function signUp(_: FormState, formData: FormData): Promise<FormState> {
  const token = formData.get("token");
  const name = formData.get("name");
  const password = formData.get("password");
  const confirmation = formData.get("confirmation");
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token) ||
      typeof name !== "string" || !name.trim() || name.trim().length > 100 ||
      typeof password !== "string" || password.length < 12 || password.length > 128 ||
      password !== confirmation) {
    return { error: "Enter your name and matching passwords of 12 to 128 characters." };
  }
  const tokenHash = hashInvitationToken(token);
  const invitation = await prisma.invitation.findUnique({ where: { tokenHash } });
  if (!invitation || invitation.expiresAt <= new Date()) {
    return { error: "This invitation is invalid or has expired. Ask an administrator for a new one." };
  }
  const hashedPassword = await hashPassword(password);
  try {
    const created = await prisma.$transaction(async (tx) => {
      const consumed = await tx.invitation.deleteMany({
        where: { id: invitation.id, expiresAt: { gt: new Date() } },
      });
      if (consumed.count !== 1) return false;
      const id = randomUUID();
      await tx.user.create({
        data: {
          id,
          name: name.trim(),
          email: invitation.email,
          emailVerified: true,
          isAdmin: invitation.isAdmin,
          accounts: {
            create: { id: randomUUID(), accountId: id, providerId: "credential", password: hashedPassword },
          },
        },
      });
      return true;
    });
    if (!created) return { error: "This invitation has already been used or has expired." };
  } catch (error) {
    console.error("Could not complete invited signup:", error);
    return { error: "Unable to create your account. The email may already be registered." };
  }
  return { success: "Your account is ready. You can now sign in." };
}

export async function inviteUser(_: FormState, formData: FormData): Promise<FormState> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user.isAdmin) return { error: "Administrator access is required." };
  const value = formData.get("email");
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "Enter a valid email address." };
  }
  if (await prisma.user.findUnique({ where: { email } })) {
    return { error: "An account with this email already exists." };
  }
  try {
    await sendInvitation(email);
  } catch (error) {
    console.error("Could not send invitation:", error);
    return { error: "Could not send the invitation. Check the email configuration and try again." };
  }
  return { success: `Invitation sent to ${email}.` };
}
