const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function workspace(permissions = []) {
    const code = fs.readFileSync(path.resolve(__dirname, "../../main/resources/static/js/piece-workspace.js"), "utf8");
    return vm.runInNewContext(code + "\nPieceWorkspace", {
        STAGE_ICON_TENSILE: "<img>", hasPermission: key => permissions.includes(key), formatTensileNumber: String, escapeHtml: String
    });
}
const view = { version: 3, base: { uts: 300, ys: 100, el: null, hb: null } };
const inputs = { uts: "۳۵۰٫۵", ys: "", el: "١٢", hb: "" };

test("only explicit higher limits are submitted, retaining the version and row basis", () => {
    const { buildChange } = workspace();
    const result = buildChange(view, inputs, false, "  نمونه  ");
    assert.deepEqual({ ...result }, { version: 3, base: view.base, uts: 350.5, ys: null, el: 12, hb: null, reset: false, reason: "نمونه" });
    for (const uts of ["299", "300", "9e4", "-5", "۳۰۰٫۰۰۱", "100000000"]) {
        assert.throws(() => buildChange(view, { ...inputs, uts }, false, "test"));
    }
    assert.throws(() => buildChange(view, inputs, false, " "));
});

test("clearing all fields needs explicit reset, and reset ignores stale inputs", () => {
    const { buildChange } = workspace();
    const data = { ...view, overrides: {uts: 330} };
    assert.throws(() => buildChange(data, { uts: "", ys: "", el: "", hb: "" }, false, "test"));
    const reset = buildChange(data, { ...inputs, uts: "invalid" }, true, "test");
    for (const k of ["uts", "ys", "el", "hb"]) assert.equal(reset[k], null);
});

test("chemistry and higher minimum actions respect separate grants and archive state", () => {
    const chemistry = workspace(["VIEW_SPECTROMETRY", "MANAGE_PIECE_ASSIGNMENT"]);
    assert.match(chemistry.chemistryMarkup(), /data-chemistry/);
    assert.doesNotMatch(chemistry.limitsMarkup({}, []), /data-limits/);
    const editor = workspace(["MANAGE_PIECE_TENSILE_LIMITS"]);
    assert.equal(editor.chemistryMarkup(), "");
    assert.match(editor.limitsMarkup({}, []), /data-limits/);
    assert.doesNotMatch(editor.limitsMarkup({archivedAt: "date"}, []), /data-limits/);
});

test("chemistry follows pagination, matches piece ID and stops on modal replacement", async () => {
    const { chemistryRows } = workspace();
    const piece = {id: "A", pieceNumber: 1, projectCode: "P"};
    const pages = [];
    const read = async ({page, pieceNumber, projectCode}) => {
        assert.equal(pieceNumber, 1);
        assert.equal(projectCode, "P");
        pages.push(page);
        return {totalPages: 2, items: [{pieceId: "B"}, {pieceId: "A", al: "7.001"}]};
    };
    const rows = await chemistryRows(piece, read, () => true);
    assert.deepEqual(pages, [0,1]);
    assert.deepEqual(Array.from(rows, r => r.al), ["7.001", "7.001"]);
    pages.length = 0;
    await chemistryRows(piece, read, () => !pages.length);
    assert.deepEqual(pages, [0]);
});

test("the preview compares every pending sample independently and excludes final decisions", () => {
    const { compareSamples } = workspace();
    const tests = ["APPROVED", "PENDING_REVIEW"].map(status => ({
        status, testIndex: 2, samples: [{uts: 330, ys: 100}, {uts: 350, ys: null}]
    }));
    const rows = compareSamples(tests, { uts: 350, ys: 100 });
    assert.equal(rows.length, 2);
    assert.deepEqual([...rows[0].failed], ["uts"]);
    assert.deepEqual([...rows[1].failed], []);
    assert.deepEqual([...rows[1].missing], ["ys"]);
});
