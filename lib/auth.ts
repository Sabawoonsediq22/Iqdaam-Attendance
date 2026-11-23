import NextAuth from 'next-auth'
import Credentials from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import { db } from "@/lib/db";
import { users } from "@/lib/schema";
import { eq } from "drizzle-orm";
import { authConfig } from "@/lib/auth.config";

// Session/callback/page config lives in lib/auth.config.ts so the edge
// proxy (proxy.ts) can reuse it without pulling in the database driver.
export const config = {
  ...authConfig,
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" }
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      async authorize(credentials: any) {
        if (!credentials?.email || !credentials?.password) {
          return null;
        }

        const user = await db
          .select()
          .from(users)
          .where(eq(users.email, credentials.email))
          .limit(1);

        if (user.length === 0) {
          return null;
        }

        const isPasswordValid = await compare(credentials.password, user[0].password);

        if (!isPasswordValid) {
          return null;
        }

        if (!user[0].isApproved) {
          return null; // User not approved yet
        }

        return {
          id: user[0].id,
          email: user[0].email,
          name: user[0].name,
          role: user[0].role,
          isApproved: user[0].isApproved,
          image: user[0].avatar,
        };
      }
    })
  ],
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const { auth, handlers } = (NextAuth as any)(config);
