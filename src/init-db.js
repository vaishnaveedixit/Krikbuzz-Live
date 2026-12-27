require("dotenv").config();
const bcrypt = require("bcryptjs");
const { pool } = require("./db");

async function main() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'FAN' CHECK (role IN ('FAN','ADMIN')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS password_reset_tokens_expiry_idx
      ON password_reset_tokens(expires_at);
    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      team_a TEXT NOT NULL,
      team_b TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'LIVE',
      innings INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS balls (
      id BIGSERIAL PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      innings INTEGER NOT NULL,
      seq BIGINT NOT NULL,
      over_number INTEGER NOT NULL,
      ball_number INTEGER NOT NULL,
      batter TEXT NOT NULL,
      bowler TEXT NOT NULL,
      runs INTEGER NOT NULL DEFAULT 0,
      extras INTEGER NOT NULL DEFAULT 0,
      extra_type TEXT,
      is_legal BOOLEAN NOT NULL DEFAULT TRUE,
      is_wicket BOOLEAN NOT NULL DEFAULT FALSE,
      wicket_type TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(match_id, seq)
    );
    CREATE INDEX IF NOT EXISTS balls_match_seq_idx ON balls(match_id, seq);
    CREATE TABLE IF NOT EXISTS predictions (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      innings INTEGER NOT NULL,
      over_number INTEGER NOT NULL,
      bucket TEXT NOT NULL CHECK (bucket IN ('0-5','6-10','11+')),
      points INTEGER NOT NULL DEFAULT 0,
      scored BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(user_id, match_id, innings, over_number)
    );
    CREATE TABLE IF NOT EXISTS chat_messages (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      moderation_status TEXT NOT NULL DEFAULT 'APPROVED',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS chat_match_created_idx ON chat_messages(match_id, created_at);
    CREATE TABLE IF NOT EXISTS ai_commentary (
      id BIGSERIAL PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      ball_seq BIGINT NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(match_id, ball_seq)
    );
  `);

  // Keep the schema compatible with recurring match cycles.
  await pool.query(`
    ALTER TABLE matches
      ADD COLUMN IF NOT EXISTS cycle INTEGER NOT NULL DEFAULT 1;

    ALTER TABLE balls
      ADD COLUMN IF NOT EXISTS cycle INTEGER NOT NULL DEFAULT 1;

    ALTER TABLE predictions
      ADD COLUMN IF NOT EXISTS cycle INTEGER NOT NULL DEFAULT 1;

    ALTER TABLE ai_commentary
      ADD COLUMN IF NOT EXISTS cycle INTEGER NOT NULL DEFAULT 1;

    ALTER TABLE predictions
      DROP CONSTRAINT IF EXISTS predictions_user_id_match_id_innings_over_number_key;

    ALTER TABLE predictions
      DROP CONSTRAINT IF EXISTS predictions_user_match_cycle_innings_over_key;

    ALTER TABLE predictions
      ADD CONSTRAINT predictions_user_match_cycle_innings_over_key
      UNIQUE (user_id, match_id, cycle, innings, over_number);

    CREATE INDEX IF NOT EXISTS balls_match_cycle_innings_seq_idx
      ON balls(match_id, cycle, innings, seq);

    CREATE INDEX IF NOT EXISTS predictions_match_cycle_idx
      ON predictions(match_id, cycle);
  `);

  await pool.query(
    `INSERT INTO matches(id,title,team_a,team_b,status)
     VALUES('demo','Krikbuzz Live Demo','Mumbai Meteors','Chennai Chargers','LIVE')
     ON CONFLICT(id) DO NOTHING`
  );

  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (email && password) {
    const hash = await bcrypt.hash(password, 12);
    await pool.query(
      `INSERT INTO users(name,email,password_hash,role) VALUES('Krikbuzz Admin',$1,$2,'ADMIN')
       ON CONFLICT(email) DO NOTHING`,
      [email.toLowerCase(), hash]
    );
    console.log(`Admin seed checked for ${email}`);
  }
  console.log("Database initialized.");
  await pool.end();
}
main().catch(async e => { console.error(e); await pool.end(); process.exit(1); });
