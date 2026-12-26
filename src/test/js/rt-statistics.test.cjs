const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const scripts = ["jalali.js", "rt-statistics.js"].map(file =>
    fs.readFileSync(path.join(__dirname, "../../main/resources/static/js", file), "utf8"));
const { group, summarize } = vm.runInNewContext(scripts.join("\n") + "\nRtStatistics");
const gh = { type: "G.H", status: "APPROVED" };
const sp = { type: "S.P", status: "NEEDS_WELDING" };
function piece(pieceId, findings, castingDate = "2026-04-21", definitionId = "A") {
    return { pieceId, definitionId, castingDate, reported: !!findings, findings: findings || [] };
}
const castings = [
    piece(1, [gh, gh, { ...gh, repeated: true }, sp]),
    piece(2, [gh]),
    ...Array.from({ length: 18 }, (_, i) => piece(i+3, i < 10 ? [] : null))
];
test("Ordibehesht: two of twenty = 10% even with incomplete inspection", () => {
    const stats = summarize(group([...castings, castings[0]], 1405)[0].months[2]);
    assert.equal(stats.total, 20);
    assert.equal(stats.affected.length, 2);
    assert.equal(stats.percent, 10);
    assert.equal(stats.clean, 10);
    assert.equal(stats.pending, 8);
    assert.equal(stats.repeated.length, 1);
    assert.equal(stats.series[0].type, "G.H");
    assert.equal(stats.series[0].count, 2);
    assert.equal(stats.series[0].percent, 10);
    assert.equal(stats.series[1].percent, 5);
});
test("type and welding filters affect the numerator alone", () => {
    const one = summarize(castings, ["G.H","S.P"], "NEEDS_WELDING");
    assert.equal(one.total, 20);
    assert.equal(one.percent, 5);
    assert.equal(one.series[0].type, "S.P");
    assert.equal(one.series[1].count, 0);
    assert.equal(one.clean, 10);
    assert.equal(one.repeated.length, 0);
    assert.equal(summarize(castings, ["CR"]).percent, 0);
    assert.equal(summarize([], ["G.H"]).percent, null);
});
test("separates row IDs and Jalali months including leap Esfand and Nowruz", () => {
    const rows = group([
        piece(1, [gh], "2025-03-20"), piece(2, [], "2025-03-21"),
        piece(3, [sp], "2025-04-20"), piece(4, [], "2025-04-21"),
        piece(5, [], "2025-04-21", "B"), piece(6, [gh], "2026-03-21")
    ], 1404);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].months[0].length, 1);
    assert.equal(rows[0].months[1].length, 2);
    assert.equal(rows[0].months[2].length, 1);
    assert.equal(rows[1].months[2][0].pieceId, 5);
    assert.equal(rows[0].months.flat().length, 4);
});
