import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendMail } from "@/lib/mail";

export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  account: { modelName: "AuthAccount" },
  user: {
    additionalFields: {
      isAdmin: { type: "boolean", defaultValue: false, input: false },
    },
  },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendMail(user.email, "Reset your Finance password", `Use this link to reset your password:\n\n${url}\n\nIf you did not request this, ignore this email.`);
    },
  },
  rateLimit: { enabled: true },
  advanced: { backgroundTasks: { handler: (promise) => after(() => promise) } },
});
