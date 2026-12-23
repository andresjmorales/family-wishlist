import postgres from "postgres";

// Reused across hot reloads in dev and warm invocations in production.
const store = globalThis as unknown as { wishlistSql?: postgres.Sql };

export function db(): postgres.Sql {
  if (!store.wishlistSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    // prepare: false keeps this working behind transaction poolers (Neon, Supabase).
    store.wishlistSql = postgres(url, { max: 5, idle_timeout: 20, prepare: false });
  }
  return store.wishlistSql;
}

export type Tx = postgres.TransactionSql;

/** An error whose message is meant to be read by the person using the app. */
export class UserError extends Error {
  constructor(message: string, public status = 400, public code?: string) {
    super(message);
  }
}
