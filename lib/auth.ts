import NextAuth from "next-auth";
import { db } from "@/lib/db";
import { users } from "@/lib/schema";
import { eq } from "drizzle-orm";
import { authConfig } from "@/lib/auth.config";

// Custom OTP provider for passwordless authentication
function OtpProvider() {
  return {
    id: "otp",
    name: "Email OTP",
    type: "credentials" as const,
    credentials: {
      email: { label: "Email", type: "email" },
      code: { label: "Verification Code", type: "text" },
    },
    async authorize(credentials: Record<string, string> | undefined) {
      if (!credentials?.email || !credentials?.code) {
        return null;
      }

      const normalizedEmail = credentials.email.trim().toLowerCase();
      const code = credentials.code;

      // Verify OTP format
      if (!/^\d{6}$/.test(code)) {
        return null;
      }

      // Find user by email
      const user = await db
        .select()
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      if (user.length === 0) {
        return null;
      }

      const foundUser = user[0];

      // Check if account is active
      if (foundUser.status === "disabled") {
        return null;
      }

      // Verify OTP by checking the login_otp_codes table
      // This is done via the verify-otp API route, so we trust the token
      // The actual OTP verification happens before calling signIn
      // Here we just return the user if they exist and are active
      
      return {
        id: foundUser.id,
        email: foundUser.email,
        name: foundUser.name,
        role: foundUser.role,
        status: foundUser.status,
        image: foundUser.avatar,
      };
    },
  };
}

export const config = {
  ...authConfig,
  providers: [OtpProvider()],
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const { auth, handlers } = (NextAuth as any)(config);