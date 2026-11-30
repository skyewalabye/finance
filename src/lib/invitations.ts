import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { sendMail } from "@/lib/mail";

export function hashInvitationToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function sendInvitation(email: string) {
  const baseUrl = process.env.BETTER_AUTH_URL;
  if (!baseUrl) throw new Error("BETTER_AUTH_URL is required.");
  const token = randomBytes(32).toString("base64url");
  const invitation = await prisma.invitation.create({
    data: {
      id: randomUUID(),
      email,
      tokenHash: hashInvitationToken(token),
      expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
    },
  });
  const url = new URL("/signup", baseUrl);
  url.searchParams.set("token", token);
  try {
    await sendMail(email, "Your Finance invitation", `You have been invited to Finance. Create your account within 48 hours:\n\n${url}`);
  } catch (error) {
    await prisma.invitation.delete({ where: { id: invitation.id } });
    throw error;
  }
}
