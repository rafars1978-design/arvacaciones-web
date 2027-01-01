// Persistencia durable. En Render el disco es efímero: con DATABASE_URL todo va a Postgres.
// Sin DATABASE_URL se siguen usando los JSON locales (desarrollo y pruebas).
import { readFile, writeFile, rename } from 'node:fs/promises'
import pg from 'pg'

const EMPTY = {
  'pending-bookings': {},
  'brokers-v2': { brokers: [], notes: {}, invites: [], audit: [], payouts: [], payoutsEnabled: false },
  social: { counts: {}, leads: [], imported: false }
}

const readJson = async (file) => {
  try {
    return JSON.parse(await readFile(file, 'utf-8'))
  } catch (err) {
    if (err.code === 'ENOENT') return null
    throw err
  }
}

const writeJson = async (file, value) => {
  await writeFile(`${file}.tmp`, JSON.stringify(value), { encoding: 'utf-8', mode: 0o600 })
  await rename(`${file}.tmp`, file)
}

export async function openPersistence({ databaseUrl, files, log = console }) {
  if (!databaseUrl) {
    return {
      kind: 'file',
      async get(key) {
        const value = await readJson(files[key])
        return value == null ? EMPTY[key] : value
      },
      async set(key, value) {
        await writeJson(files[key], value)
      }
    }
  }

  const pool = new pg.Pool({
    connectionString: databaseUrl,
    ssl: /localhost|127\.0\.0\.1/.test(databaseUrl) ? false : { rejectUnauthorized: false }
  })
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_documents (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `)

  const getRow = async (key) => {
    const r = await pool.query('SELECT value FROM app_documents WHERE key = $1', [key])
    return r.rows[0]?.value ?? null
  }
  const setRow = async (key, value) => {
    await pool.query(
      `INSERT INTO app_documents (key, value, updated_at) VALUES ($1, $2::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, JSON.stringify(value)]
    )
  }

  // Primera vez: si Postgres está vacío y queda un JSON del disco, se importa y no se vuelve a pisar.
  for (const key of Object.keys(files)) {
    const existing = await getRow(key)
    if (existing != null) continue
    const fromFile = await readJson(files[key])
    await setRow(key, fromFile == null ? EMPTY[key] : fromFile)
    if (fromFile != null) log.log(`[Persist] migrado ${key} desde JSON a Postgres`)
  }

  return {
    kind: 'postgres',
    async get(key) {
      const value = await getRow(key)
      return value == null ? EMPTY[key] : value
    },
    async set(key, value) {
      await setRow(key, value)
    },
    close: () => pool.end()
  }
}
