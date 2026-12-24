// Run with Playwright and optionally CHROME_BIN. All requests stay in the fixture.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
    const root = path.resolve(__dirname, "../../main/resources/static");
    const out = path.resolve(__dirname, "../../../target/login-preview");
    fs.mkdirSync(out, { recursive: true });
    const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
    try {
        const page = await browser.newPage({ reducedMotion: "reduce" });
        page.setDefaultTimeout(5000);
        const errors = [], attempts = [];
        const user = { id: "demo", username: "operator", fullName: "آزمایشی", role: "OPERATOR", permissions: [] };
        page.on("pageerror", error => errors.push(error.message));
        await page.route("**/*", route => {
            const url = new URL(route.request().url());
            if (url.origin !== "https://login.test") return route.abort();
            if (url.pathname === "/api/auth/login") {
                attempts.push(route.request().postDataJSON());
                return attempts.length === 1
                    ? route.fulfill({ status: 401, json: { message: "اطلاعات ورود صحیح نیست" } })
                    : route.fulfill({ json: { ...user, token: "synthetic" } });
            }
            if (url.pathname === "/api/auth/me") return route.fulfill({ json: user });
            if (url.pathname.startsWith("/api/")) return route.fulfill({ json: [] });
            const file = path.resolve(root, url.pathname === "/" ? "index.html" : "." + url.pathname);
            return file.startsWith(root + path.sep) && fs.existsSync(file)
                ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
        });
        await page.goto("https://login.test/");
        await page.evaluate(() => document.fonts.ready);
        const activeScene = () => page.locator("#login-screen").getAttribute("data-active-scene");
        const visibleScene = page.locator(".login-art [data-login-scene]:visible");
        const initial = await activeScene();
        assert.ok(initial);
        assert.equal(await visibleScene.getAttribute("data-login-scene"), initial);
        const theme = page.locator(".login-theme-slot button");
        const themes = await page.evaluate(() => ThemeManager.list().map(t => t.id));
        for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1400, 850]]) {
            await page.setViewportSize({ width, height });
            for (const id of themes) {
                const fits = await page.evaluate(id => {
                    ThemeManager.apply(id, { persist: false, animate: false });
                    const box = selector => document.querySelector(selector).getBoundingClientRect();
                    return document.body.scrollWidth <= innerWidth &&
                        box(".login-brand").right < box(".login-theme-slot").left &&
                        box(".login-theme-slot").bottom < box("#login-title").top &&
                        box("#btn-login-submit").bottom <= box(".login-card").bottom;
                }, id);
                assert.ok(fits, id + " @ " + width);
                assert.equal(await activeScene(), initial);
                if (["classic", "foundry-green", "foundry"].includes(id)) {
                    await page.screenshot({ path: path.join(out, id + "-" + width + ".png"), fullPage: true, animations: "disabled" });
                }
            }
        }
        await theme.click();
        await page.locator('.theme-panel:visible [data-theme-id="foundry-green"]').click();
        await page.keyboard.press("Escape");
        assert.equal(await activeScene(), initial);
        await page.reload();
        const next = await activeScene();
        assert.ok(next);
        assert.notEqual(next, initial);
        assert.equal(await page.locator("html").getAttribute("data-theme"), "foundry-green");
        assert.match(await theme.innerText(), /سبز/);
        const password = page.locator("#input-login-password");
        const username = page.locator("#input-login-username");
        await username.fill(" operator ");
        await password.fill("demo-only");
        await page.click("#login-show-password");
        assert.equal(await password.getAttribute("type"), "text");
        assert.equal(attempts.length, 0);
        await password.press("Enter");
        await page.waitForSelector("#login-error:not(:empty)");
        assert.equal(await password.getAttribute("type"), "password");
        assert.equal(await password.getAttribute("aria-invalid"), "true");
        assert.equal(await page.innerText("#login-error"), "اطلاعات ورود صحیح نیست");
        assert.equal(await activeScene(), next);
        await page.click("#btn-login-submit");
        await page.waitForSelector("#app-shell");
        assert.deepEqual(attempts, Array(2).fill({ username: "operator", password: "demo-only" }));
        await page.reload();
        await page.waitForSelector("#app-shell");
        await page.click("#btn-logout");
        await page.waitForSelector("#form-login");
        assert.equal(await password.inputValue(), "");
        assert.equal(await page.innerText("#login-error"), "");
        assert.notEqual(await activeScene(), next);
        assert.equal(await visibleScene.getAttribute("data-login-scene"), await activeScene());

        // Exercise every illustration without adding a test switch to the app.
        const names = await page.locator(".login-art [data-login-scene]").evaluateAll(
            nodes => nodes.map(node => node.dataset.loginScene)
        );
        const animationCount = () => visibleScene.evaluate(node => node.getAnimations({ subtree: true }).length);
        for (const [index, name] of names.entries()) {
            await page.evaluate(fraction => {
                const screen = document.getElementById("login-screen");
                const random = Math.random;
                try {
                    localStorage.removeItem("pm_last_login_scene");
                    delete screen.dataset.activeScene;
                    Math.random = () => fraction;
                    selectLoginScene(screen);
                } finally {
                    Math.random = random;
                }
            }, (index + .5) / names.length);
            assert.equal(await visibleScene.getAttribute("data-login-scene"), name);
            assert.equal(await animationCount(), 0, name + " reduced motion");
            for (const [width, height] of [[390, 844], [1400, 850]]) {
                await page.setViewportSize({ width, height });
                await page.screenshot({ path: path.join(out, name + "-" + width + ".png"), fullPage: true });
            }
            await page.emulateMedia({ reducedMotion: "no-preference" });
            assert.ok(await animationCount() > 0, name + " motion enabled");
            await page.emulateMedia({ reducedMotion: "reduce" });
        }
        assert.deepEqual(errors, []);
        console.log("Login OK:", themes.length, "themes, 4 layouts, error, success, session restore and logout.");
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
