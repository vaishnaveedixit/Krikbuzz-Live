require("dotenv").config();

const WebSocket = require("ws");
const { Pool } = require("pg");

const TOTAL_CLIENTS = 50;
const TARGET_BALLS = 5;
const TIMEOUT_MS = 35000;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  const result = await pool.query(
    "SELECT COALESCE(MAX(seq), 0)::int AS seq FROM balls WHERE match_id = $1",
    ["demo"]
  );

  const baseSeq = result.rows[0].seq;
  console.log("Starting sequence:", baseSeq);
  console.log("Connecting", TOTAL_CLIENTS, "fans...");

  const clients = [];
  const received = new Map();
  const completed = [];
  let connected = 0;
  let duplicates = 0;
  let outOfOrder = 0;
  let finished = false;

  function finish() {
    if (finished) return;
    finished = true;

    console.log("\n===== 50 FAN TEST RESULTS =====");
    console.log("Connected:", connected, "/", TOTAL_CLIENTS);
    console.log("Fully received balls:", completed.length);
    console.log("Duplicate deliveries:", duplicates);
    console.log("Out-of-order deliveries:", outOfOrder);

    for (const item of completed) {
      console.log(
        `Ball ${item.seq}: ${item.clients}/50 clients | ` +
        `delivery spread: ${item.spread} ms`
      );
    }

    const passed =
      connected === TOTAL_CLIENTS &&
      completed.length >= TARGET_BALLS &&
      completed.every(x => x.clients === TOTAL_CLIENTS && x.spread < 1000) &&
      duplicates === 0 &&
      outOfOrder === 0;

    console.log("\nRESULT:", passed ? "PASS" : "FAIL");
    console.log("Note: This is a localhost test, not a production load test.");

    clients.forEach(ws => {
      try { ws.close(); } catch {}
    });

    pool.end();
  }

  for (let i = 0; i < TOTAL_CLIENTS; i++) {
    const ws = new WebSocket(
      `ws://localhost:4000/ws?matchId=demo&since=${baseSeq}`
    );

    let lastSeq = baseSeq;

    ws.on("open", () => {
      connected++;
      if (connected === TOTAL_CLIENTS) {
        console.log("All 50 fans connected. Waiting for live balls...");
      }
    });

    ws.on("message", raw => {
      let msg;

      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.type !== "ball") return;

      const seq = Number(msg.seq ?? msg.ball?.seq);
      if (!Number.isInteger(seq)) return;

      if (seq <= lastSeq) {
        if (seq === lastSeq) duplicates++;
        else outOfOrder++;
      } else {
        lastSeq = seq;
      }

      if (!received.has(seq)) received.set(seq, new Map());

      const fans = received.get(seq);

      if (!fans.has(i)) {
        fans.set(i, Date.now());
      }

      if (fans.size === TOTAL_CLIENTS &&
          !completed.some(x => x.seq === seq)) {
        const times = [...fans.values()];
        const spread = Math.max(...times) - Math.min(...times);

        completed.push({
          seq,
          clients: fans.size,
          spread
        });

        console.log(
          `Completed ball ${seq}: all 50 fans received it, spread ${spread} ms`
        );

        if (completed.length >= TARGET_BALLS) finish();
      }
    });

ws.on("error", err => {
  console.log(`Client ${i + 1} error:`, {
    message: err.message,
    code: err.code,
    stack: err.stack
  });
});
    clients.push(ws);
  }

  setTimeout(finish, TIMEOUT_MS);
}

main().catch(async err => {
  console.error("Test failed:", err.message);
  await pool.end();
  process.exitCode = 1;
});
