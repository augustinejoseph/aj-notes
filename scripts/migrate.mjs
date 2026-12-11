import postgres from "postgres";
import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
const sql = postgres(process.env.DATABASE_URL, { max: 1 });
try {
  const directory = new URL("../drizzle/", import.meta.url);
  const files = (await readdir(directory))
    .filter((name) => /^\d+_.*\.sql$/.test(name))
    .sort();
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(8374201)`;
    await tx`CREATE TABLE IF NOT EXISTS notes_migrations (name text PRIMARY KEY, hash text NOT NULL)`;
    for (const file of files) {
      const source = await readFile(new URL(file, directory), "utf8");
      const hash = createHash("sha256").update(source).digest("hex");
      const name = file.slice(0, -4);
      const [previous] =
        await tx`SELECT hash FROM notes_migrations WHERE name=${name}`;
      if (previous) {
        if (previous.hash !== hash)
          throw new Error(`Applied migration changed: ${name}`);
        continue;
      }
      await tx.unsafe(source);
      await tx`INSERT INTO notes_migrations VALUES (${name},${hash})`;
    }
  });
  console.log("Notes migrations applied");
} finally {
  await sql.end();
}
