import type { User, Session } from "next-auth";
import type { JWT } from "next-auth/jwt";

/**
 * Edge-safe NextAuth configuration, shared by two instances:
 *   - lib/auth.ts (Node runtime) spreads it and adds the database-backed
 *     Credentials provider used for sign-in;
 *   - proxy.ts (edge) uses it as-is to gate page requests before they reach
 *     a layout or a component.
 *
 * Nothing here may import server-only modules (db, bcrypt) — the proxy
 * bundler runs on the edge and would fail on them. The callbacks only copy
 * claims that are already inside the JWT.
 *
 * Note the role claim is frozen into the token at sign-in; authoritative
 * role checks on the server re-read the database through lib/guard.ts.
 */
export const authConfig = {
  secret: process.env.AUTH_SECRET,
  providers: [],
  session: {
    strategy: "jwt",
  },
  callbacks: {
    async jwt({ token, user }: { token: JWT; user?: User }) {
      if (user) {
        token.name = user.name;
        token.role = user.role;
        token.isApproved = user.isApproved;
        token.image = user.image;
      }
      return token;
    },
    async session({ session, token }: { session: Session; token: JWT }) {
      if (token) {
        session.user.id = token.sub;
        session.user.name = token.name;
        session.user.role = token.role;
        session.user.isApproved = token.isApproved;
        session.user.image = token.image;
      }
      return session;
    },
  },
  pages: {
    signIn: "/auth",
    signOut: "/",
  },
};
