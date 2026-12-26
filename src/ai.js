const { query } = require("./db");

async function gemini(prompt) {
  if (!process.env.GEMINI_API_KEY) return null;
  const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.3, maxOutputTokens: 120 } }),
    signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) throw new Error(`Gemini HTTP ${response.status}`);
  const data = await response.json();
  return data.candidates?.[0]?.content?.parts?.map(p => p.text).join("").trim() || null;
}

async function generateCommentary(ball) {
  const extraType = String(ball.extraType ?? ball.extra_type ?? "").toLowerCase();
  const isWicket = Boolean(ball.isWicket ?? ball.is_wicket);

  // Important events use deterministic commentary to avoid false descriptions.
  if (isWicket || extraType) {
    return fallbackCommentary(ball);
  }

  const prompt = `Write one short cricket commentary line.
Use ONLY these verified delivery facts: ${JSON.stringify(ball)}.
Rules:
- Never invent a wicket, boundary, player action or match context.
- runs means batter runs; extras means additional runs.
- Six means exactly 6 batter runs; four means exactly 4 batter runs.
- Describe only the recorded delivery.
- Return one short sentence.`;

  try {
    return await gemini(prompt) || fallbackCommentary(ball);
  } catch {
    return fallbackCommentary(ball);
  }
}

function fallbackCommentary(b) {
  const batter = b.batter || "The batter";
  const bowler = b.bowler || "The bowler";
  const runs = Number(b.runs ?? 0);
  const extras = Number(b.extras ?? 0);
  const total = runs + extras;
  const isWicket = Boolean(b.isWicket ?? b.is_wicket);
  const extraType = String(b.extraType ?? b.extra_type ?? "").toLowerCase();
  const wicketType = String(b.wicketType ?? b.wicket_type ?? "").toLowerCase();

  if (isWicket) {
    const dismissal = wicketType ? ` (${wicketType.replaceAll("_", " ")})` : "";
    return `WICKET! ${batter} is dismissed${dismissal}.`;
  }

  if (extraType === "no-ball") {
    return `No-ball! ${total} total run(s) added to the innings.`;
  }

  if (extraType === "wide") {
    return `Wide ball! ${total} total run(s) added to the innings.`;
  }

  if (extraType) {
    return `${extraType.replaceAll("_", " ")}! ${total} total run(s) added to the innings.`;
  }

  if (runs === 6) return `${batter} sends it over the boundary for six!`;
  if (runs === 4) return `${batter} finds the boundary for four.`;
  if (total === 0) return `${bowler} keeps it tight. No runs from the delivery.`;

  return `${batter} scores ${total} run(s).`;
}

async function askMatch(matchId, question) {
  const matchRes = await query(
    "SELECT * FROM matches WHERE id=$1",
    [matchId]
  );

  if (!matchRes.rowCount) {
    return "I don't have enough verified match data to answer that question.";
  }

  const match = matchRes.rows[0];

  const ballsRes = await query(
    `SELECT * FROM balls
     WHERE match_id=$1 AND cycle=$2 AND innings=$3
     ORDER BY seq`,
    [matchId, match.cycle, match.innings]
  );

  const balls = ballsRes.rows;
  const q = question.toLowerCase();

  if (!balls.length) {
    return "There are no deliveries recorded yet, so I can't answer from verified match data.";
  }

  const total = balls.reduce(
    (sum, b) => sum + Number(b.runs) + Number(b.extras), 0
  );
  const wickets = balls.filter(b => b.is_wicket).length;
  const legal = balls.filter(b => b.is_legal).length;

  const batters = {};
  const bowlers = {};

  for (const b of balls) {
    batters[b.batter] = (batters[b.batter] || 0) + Number(b.runs);
    const bowlerCreditedDismissals = new Set([
      "bowled", "caught", "caught_and_bowled",
      "lbw", "stumped", "hit_wicket"
    ]);

    const wicketType = String(b.wicket_type || "").toLowerCase();

    if (b.is_wicket && bowlerCreditedDismissals.has(wicketType)) {
      bowlers[b.bowler] = (bowlers[b.bowler] || 0) + 1;
    }
  }

  const topBatter = Object.entries(batters).sort((a,b) => b[1]-a[1])[0];
  const topBowler = Object.entries(bowlers)
    .filter(([, wickets]) => wickets > 0)
    .sort((a,b) => b[1]-a[1])[0];

  const latestOverNumber = Number(balls[balls.length - 1].over_number);
  const latestOverBalls = balls.filter(
    b => Number(b.over_number) === latestOverNumber
  );

  const latestOverRuns = latestOverBalls.reduce(
    (sum,b) => sum + Number(b.runs) + Number(b.extras), 0
  );

  const facts = {
    cycle: Number(match.cycle),
    innings: Number(match.innings),
    totalRuns: total,
    wickets,
    legalBalls: legal,
    overs: `${Math.floor(legal/6)}.${legal%6}`,
    runRate: legal ? Number((total/(legal/6)).toFixed(2)) : 0,
    topScorer: topBatter ? {name:topBatter[0],runs:topBatter[1]} : null,
    mostWickets: topBowler ? {name:topBowler[0],wickets:topBowler[1]} : null,
    latestOver: {
      over: latestOverNumber,
      runs: latestOverRuns,
      deliveries: latestOverBalls.length,
      legalBalls: latestOverBalls.filter(b => b.is_legal).length
    }
  };

  if (/top scorer|most runs|highest run/.test(q))
    return topBatter ? `${topBatter[0]} is the top scorer with ${topBatter[1]} runs in the current innings.` : "No batter has scored yet.";

  if (/most wickets|top bowler|best bowler/.test(q))
    return topBowler ? `${topBowler[0]} has taken the most wickets (${topBowler[1]}) in the current innings.` : "No wickets have been recorded yet.";

  if (/run rate/.test(q))
    return `The current run rate is ${facts.runRate.toFixed(2)} runs per over.`;

  if (/how many wickets|wickets fallen/.test(q))
    return `${wickets} wicket(s) have fallen in the current innings.`;

  if (/total runs|score|how many runs/.test(q))
    return `The current innings score is ${total}/${wickets}.`;

  if (/last over|latest over/.test(q)) {
    const complete = facts.latestOver.legalBalls === 6;
    return `Latest over ${latestOverNumber} ${complete ? "is complete" : "is in progress"}: ${latestOverRuns} runs from ${latestOverBalls.length} deliveries (${facts.latestOver.legalBalls} legal balls).`;
  }

  try {
    const answer = await gemini(
      `Answer using ONLY the verified JSON facts below. If the facts do not answer the question, say exactly: "I don't have enough verified match data to answer that question." Never infer missing statistics. Facts: ${JSON.stringify(facts)} Question: ${question}`
    );

    return answer || "I don't have enough verified match data to answer that question.";
  } catch {
    return "I don't have enough verified match data to answer that question.";
  }
}

async function moderate(text) {
  const lower = String(text || "").toLowerCase();

  const blocked = [
    /\bkill yourself\b/,
    /\bgo die\b/,
    /\bi will kill you\b/,
    /\bfuck you\b/,
    /\bn[i1]gg[a@]r\b/,
    /\bretard\b/,
    /\bslut\b/
  ];

  const localCheck = () => !blocked.some(pattern => pattern.test(lower));

  // Block clearly abusive messages before calling Gemini.
  if (!localCheck()) return false;

  if (!process.env.GEMINI_API_KEY) {
    return localCheck();
  }

  try {
    const result = await gemini(
      `Classify this user chat message for targeted harassment, threats, hate speech or severe abuse. Reply only ALLOW or BLOCK. Message: ${text}`
    );

    const decision = String(result || "").trim().toUpperCase();

    if (decision === "ALLOW") return true;
    if (decision === "BLOCK") return false;

    // Unexpected AI response: fail closed.
    return false;
  } catch (error) {
    const message = String(error.message || "");

    const temporaryFailure =
      /Gemini HTTP (429|500|502|503|504)/i.test(message) ||
      /timeout|timed out|fetch failed|network/i.test(message);

    if (temporaryFailure) {
      console.warn("Gemini moderation temporarily unavailable; using local fallback.");
      return localCheck();
    }

    console.error("Gemini moderation configuration/API error:", message);
    return false;
  }
}
module.exports = { generateCommentary, askMatch, moderate, fallbackCommentary };
