function bucketFor(runs) {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}
function scoreBucket(predicted, actual) {
  const order = ["0-5", "6-10", "11+"];
  if (predicted === actual) return 10;
  return Math.abs(order.indexOf(predicted) - order.indexOf(actual)) === 1 ? 3 : 0;
}
function scoreboard(balls) {
  const runs = balls.reduce((s,b) => s + Number(b.runs) + Number(b.extras), 0);
  const wickets = balls.filter(b => b.is_wicket).length;
  const legal = balls.filter(b => b.is_legal).length;
  const overs = `${Math.floor(legal / 6)}.${legal % 6}`;
  const runRate = legal ? Number((runs / (legal / 6)).toFixed(2)) : 0;
  return { runs, wickets, overs, legalBalls: legal, runRate };
}
module.exports = { bucketFor, scoreBucket, scoreboard };
