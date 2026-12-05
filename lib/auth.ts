import NextAuth from "next-auth";
import { verifyOtp } from "@/lib/auth-otp";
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

      // Authoritative check: verify the hashed code from the database and
      // consume it. The credentials endpoint is public, so trusting an earlier
      // client-side verification would let anyone sign in with a guessed code.
      const result = await verifyOtp(normalizedEmail, code);
      if (!result.valid) {
        return null;
      }

      const foundUser = result.user;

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
