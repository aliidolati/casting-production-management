const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "../../main/resources/static");
const auth = fs.readFileSync(path.join(root, "js/auth.js"), "utf8");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const names = Array.from(html.matchAll(/data-login-scene="([^"]+)"/g), match => match[1]);

function fixture(storage, random = 0) {
    const context = {
        document: { addEventListener() {} },
        localStorage: storage,
        Math: { floor: Math.floor, random: () => random },
    };
    vm.runInNewContext(auth, context);
    const scenes = names.map(loginScene => ({
        dataset: { loginScene },
        setAttribute(name, value) { this[name] = value; },
    }));
    const screen = {
        dataset: {},
        classList: { contains: () => screen.hidden },
        querySelectorAll: () => scenes,
    };
    return (hidden = false) => {
        screen.hidden = hidden;
        context.selectLoginScene(screen);
        const visible = scenes.filter(scene => scene.display === "inline");
        assert.equal(visible.length, 1);
        assert.equal(visible[0].dataset.loginScene, screen.dataset.activeScene);
        return screen.dataset.activeScene;
    };
}

test("all six login scenes are selectable and stay put on a repeated prompt", () => {
    assert.deepEqual(names, ["casting", "machining", "heat", "tensile", "welding", "radiography"]);
    for (const [index, name] of names.entries()) {
        const show = fixture({ getItem: () => "retired", setItem() {} }, (index + .5) / names.length);
        assert.equal(show(), name);
        assert.equal(show(), name);
        assert.notEqual(show(true), name);
    }
});

test("reloading excludes the stored scene even with the same random draw", () => {
    const values = new Map();
    const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
    const first = fixture(storage)();
    assert.deepEqual([...values], [["pm_last_login_scene", first]]);
    assert.notEqual(fixture(storage)(), first);
});

test("a failed storage read or write still allows a different illustration on logout", () => {
    function blocked() { throw new Error("storage unavailable"); }
    const show = fixture({ getItem: blocked, setItem: blocked });
    const first = show();
    assert.equal(show(), first);
    assert.notEqual(show(true), first);
});
