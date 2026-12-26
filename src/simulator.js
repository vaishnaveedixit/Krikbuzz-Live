const { query, pool } = require("./db");
const { generateCommentary } = require("./ai");
const { bucketFor, scoreBucket } = require("./cricket");

const batters = ["Aarav Sharma", "Kabir Patel", "Ishaan Rao", "Dev Mehta"];
const bowlers = ["Arjun Singh", "Rohan Nair", "Vivaan Das"];

let timer = null;
let busy = false;

async function broadcast(server, matchId, message) {
  const payload = JSON.stringify(message);

  for (const client of server.clients) {
    if (client.readyState === 1 && client.matchId === matchId) {
      client.send(payload);
    }
  }
}

async function scoreCompletedOver(matchId, cycle, innings, overNumber) {
  const result = await query(
    `SELECT COALESCE(SUM(runs + extras), 0)::int AS runs
     FROM balls
     WHERE match_id=$1 AND cycle=$2 AND innings=$3 AND over_number=$4`,
    [matchId, cycle, innings, overNumber]
  );

  const actual = bucketFor(Number(result.rows[0].runs));

  const predictions = await query(
    `SELECT id, bucket
     FROM predictions
     WHERE match_id=$1 AND cycle=$2 AND innings=$3
       AND over_number=$4 AND scored=false`,
    [matchId, cycle, innings, overNumber]
  );

  for (const prediction of predictions.rows) {
    await query(
      "UPDATE predictions SET points=$1, scored=true WHERE id=$2",
      [scoreBucket(prediction.bucket, actual), prediction.id]
    );
  }
}

async function simulateOne(server, matchId = "demo") {
  if (busy) return;
  busy = true;

  let client;

  try {
    client = await pool.connect();
    await client.query("BEGIN");

    const matchResult = await client.query(
      "SELECT * FROM matches WHERE id=$1 FOR UPDATE",
      [matchId]
    );

    if (!matchResult.rowCount) {
      throw new Error("Match not found");
    }

    const match = matchResult.rows[0];
    const cycle = Number(match.cycle);
    const innings = Number(match.innings);

    const state = await client.query(
      `SELECT
         COUNT(*) FILTER (WHERE is_legal)::int AS legal,
         COUNT(*) FILTER (WHERE is_wicket)::int AS wickets
       FROM balls
       WHERE match_id=$1 AND cycle=$2 AND innings=$3`,
      [matchId, cycle, innings]
    );

    const sequenceResult = await client.query(
      "SELECT COALESCE(MAX(seq), 0)::bigint AS seq FROM balls WHERE match_id=$1",
      [matchId]
    );

    const seq = Number(sequenceResult.rows[0].seq) + 1;
    const legalBefore = Number(state.rows[0].legal);
    const wicketsBefore = Number(state.rows[0].wickets);

    const outcomes = [
      { runs: 0, extras: 0, legal: true },
      { runs: 1, extras: 0, legal: true },
      { runs: 2, extras: 0, legal: true },
      { runs: 3, extras: 0, legal: true },
      { runs: 4, extras: 0, legal: true },
      { runs: 6, extras: 0, legal: true },
      { runs: 0, extras: 0, legal: true, wicket: true },
      { runs: 0, extras: 1, legal: false, extraType: "wide" },
      { runs: 0, extras: 1, legal: false, extraType: "no-ball" }
    ];

    const outcome = outcomes[Math.floor(Math.random() * outcomes.length)];

    const overNumber = Math.floor(legalBefore / 6);
    const ballNumber = (legalBefore % 6) + 1;

    const batter = batters[(seq - 1) % batters.length];
    const bowler = bowlers[Math.floor(legalBefore / 6) % bowlers.length];

    const insert = await client.query(
      `INSERT INTO balls(
         match_id, cycle, innings, seq, over_number, ball_number,
         batter, bowler, runs, extras, extra_type, is_legal,
         is_wicket, wicket_type
       )
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [
        matchId, cycle, innings, seq, overNumber, ballNumber,
        batter, bowler, outcome.runs, outcome.extras,
        outcome.extraType || null, outcome.legal,
        !!outcome.wicket, outcome.wicket ? "bowled" : null
      ]
    );

    const ball = insert.rows[0];

    const legalAfter = legalBefore + (outcome.legal ? 1 : 0);
    const wicketsAfter = wicketsBefore + (outcome.wicket ? 1 : 0);

    const inningsFinished = legalAfter >= 120 || wicketsAfter >= 10;

    if (inningsFinished) {
      if (innings === 1) {
        await client.query(
          "UPDATE matches SET innings=2, status='LIVE' WHERE id=$1",
          [matchId]
        );
      } else {
        await client.query(
          "UPDATE matches SET innings=1, cycle=cycle+1, status='LIVE' WHERE id=$1",
          [matchId]
        );
      }
    }

    await client.query("COMMIT");

    const wireBall = {
      type: "ball",
      seq: Number(ball.seq),
      cycle,
      innings: Number(ball.innings),
      over: Number(ball.over_number),
      ball: Number(ball.ball_number),
      batter: ball.batter,
      bowler: ball.bowler,
      runs: Number(ball.runs),
      extras: Number(ball.extras),
      extraType: ball.extra_type,
      isLegal: ball.is_legal,
      isWicket: ball.is_wicket,
      wicketType: ball.wicket_type
    };

    await broadcast(server, matchId, wireBall);

    generateCommentary({ ...wireBall })
      .then(async commentary => {
        await query(
          `INSERT INTO ai_commentary(match_id, ball_seq, cycle, text)
           VALUES($1,$2,$3,$4)
           ON CONFLICT DO NOTHING`,
          [matchId, seq, cycle, commentary]
        );

        await broadcast(server, matchId, {
          type: "commentary",
          seq,
          cycle,
          text: commentary
        });
      })
      .catch(error => {
        console.error("Commentary error:", error.message);
      });

    if ((outcome.legal && ballNumber === 6) || inningsFinished) {
      await scoreCompletedOver(matchId, cycle, innings, overNumber);

      if (outcome.legal && ballNumber === 6) {
        await broadcast(server, matchId, {
          type: "over_complete",
          cycle,
          innings,
          over: overNumber
        });
      }
    }

    if (inningsFinished) {
      await broadcast(server, matchId, {
        type: "innings_complete",
        cycle,
        innings
      });
    }
  } catch (error) {
    if (client) {
      await client.query("ROLLBACK").catch(() => {});
    }

    console.error("Simulator error:", error.message);
  } finally {
    if (client) client.release();
    busy = false;
  }
}

function startSimulator(server) {
  if (timer) return;

  const interval = Math.max(
    1000,
    Number(process.env.SIMULATOR_INTERVAL_MS || 2500)
  );

  timer = setInterval(() => simulateOne(server), interval);
  simulateOne(server);
}

module.exports = { startSimulator, simulateOne, broadcast };
