import type { DefaultSession } from "next-auth";

export type LumaUserRole = "customer" | "designer" | "admin";

declare module "next-auth" {
  interface User {
    role?: LumaUserRole;
  }

  interface Session {
    user: {
      id: string;
      role: LumaUserRole;
    } & DefaultSession["user"];
  }
}
