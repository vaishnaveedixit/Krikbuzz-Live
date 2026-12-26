const test = require("node:test");
const assert = require("node:assert/strict");
const { bucketFor, scoreBucket, scoreboard } = require("../src/cricket");

test("bucket mapping", () => {
  assert.equal(bucketFor(5), "0-5");
  assert.equal(bucketFor(6), "6-10");
  assert.equal(bucketFor(11), "11+");
});
test("prediction scoring", () => {
  assert.equal(scoreBucket("6-10","6-10"),10);
  assert.equal(scoreBucket("0-5","6-10"),3);
  assert.equal(scoreBucket("0-5","11+"),0);
});
test("scoreboard counts only legal balls as overs", () => {
  const score=scoreboard([
    {runs:4,extras:0,is_legal:true,is_wicket:false},
    {runs:0,extras:1,is_legal:false,is_wicket:false},
    {runs:0,extras:0,is_legal:true,is_wicket:true}
  ]);
  assert.equal(score.runs,5);
  assert.equal(score.wickets,1);
  assert.equal(score.overs,"0.2");
});
