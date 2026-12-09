const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright");

const base = process.env.SMART_WATCH_BASE || "http://127.0.0.1:18089";
const output = process.env.SMART_WATCH_SCREENSHOTS || path.resolve("target/smart-watch-screenshots");

async function loadFromServer(page) {
    try {
        await page.goto(base, { timeout: 5000 });
        return;
    } catch (error) {
        if (!/ERR_ABORTED|ERR_BLOCKED_BY_ADMINISTRATOR/.test(error.message)) throw error;
    }
    // Managed Chromium can block local navigation. Assets and API responses still come from the same running fixture.
    const get = async (target) => {
        const response = await fetch(new URL(target, base));
        assert(response.ok, `Could not load ${target}`);
        return response;
    };
    let html = await (await get("/")).text();
    const inlineCss = async (target) => {
        let css = await (await get(target)).text();
        for (const [statement, url] of css.matchAll(/@import\s+url\(["']?(.*?)["']?\)\s*;/g)) {
            css = css.replace(statement, await inlineCss(new URL(url, new URL(target, base))));
        }
        for (const [statement, url] of css.matchAll(/url\(["']?(\.\.\/fonts\/[^"')]+)["']?\)/g)) {
            const response = await get(new URL(url, new URL(target, base)));
            const data = Buffer.from(await response.arrayBuffer()).toString("base64");
            css = css.replace(statement, `url(data:font/woff2;base64,${data})`);
        }
        return css;
    };
    for (const [node, url] of html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)) {
        html = html.replace(node, () => "<style></style>");
        html = html.replace("<style></style>", () => "<style>" + "__WATCH_CSS__" + "</style>");
        const css = await inlineCss(url);
        html = html.replace("__WATCH_CSS__", () => css);
    }
    for (const [node, url] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
        const js = await (await get(url)).text();
        html = html.replace(node, () => "<script>" + js.replace(/<\/script/gi, "<\\\\/script") + "</script>");
    }
    await page.exposeFunction("watchFixtureRequest", async (input, options) => {
        const endpoint = String(input).replace(/^null/, "");
        const url = new URL(endpoint, base);
        assert.equal(url.origin, new URL(base).origin);
        assert(url.pathname.startsWith("/api/"));
        const response = await fetch(url, options);
        return { status: response.status, text: await response.text() };
    });
    const bridge = `<script>
        for (const key of ["localStorage","sessionStorage"]) {
            const values = new Map();
            Object.defineProperty(window, key, {
                value: { getItem: name => values.get(name) ?? null, setItem: (name, value) => values.set(name, String(value)),
                    removeItem: name => values.delete(name), clear: () => values.clear() },
            });
        }
        const replaceState = history.replaceState.bind(history);
        history.replaceState = (state, title, url) => {
            if (location.protocol === "about:" && url === location.pathname + location.search) {
                location.hash = "";
                return;
            }
            return replaceState(state, title, url);
        };
        window.fetch = (input, options) => watchFixtureRequest(input, options).then(result =>
            new Response(result.status === 204 ? null : result.text, { status: result.status }));
    </script>`;
    await page.setContent(html.replace("<head>", "<head>" + bridge), { waitUntil: "domcontentloaded" });
}

(async () => {
    await fs.mkdir(output, { recursive: true });
    const browser = await chromium.launch({
        executablePath: process.env.CHROME_BIN || "/usr/bin/chromium",
        args: ["--no-sandbox", "--disable-crashpad-for-testing", "--no-proxy-server"],
    });
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        const errors = [];
        page.on("pageerror", (error) => {
            errors.push(error.message);
            console.error(error.message);
        });
        const screenshot = async (name) => {
            await page.evaluate(() => document.fonts.ready);
            await page.screenshot({ path: path.join(output, name + ".png"), animations: "disabled" });
        };
        await loadFromServer(page);
        await page.locator("#input-login-username").fill("watch-browser");
        await page.locator("#input-login-password").fill("Synthetic-Watch-Only1");
        await page.locator("#btn-login-submit").click();
        await page.locator("#dashboard-tab-btn-smart-watch").click();
        await page.locator(".smart-watch-table").waitFor();
        await screenshot("01-dashboard");
        await page.locator(".smart-watch-table button").filter({ hasText: "جزئیات" }).last().click();
        await page.locator(".smart-watch-progress progress").waitFor();
        await screenshot("02-details");
        await page.locator("#modal-close").click();

        await page.locator("#btn-notifications").click();
        await page.locator(".smart-watch-notice").waitFor();
        await screenshot("03-notification");
        await page.locator(".smart-watch-notice").first().click();
        await page.locator("#smart-watch-profile-action .is-watched").waitFor();
        await screenshot("04-piece-profile");

        await page.locator("#smart-watch-profile-action button").click();
        await page.locator("#nested-modal-body [data-watch-action=new]").click();
        const editor = page.locator("#nested-modal-body .smart-watch-editor");
        await editor.locator("[name=title]").fill("کنترل ترکیبی کشش");
        await screenshot("05-create");
        await editor.getByRole("button", { name: "ادامه به تعریف شروط" }).click();
        const rule = editor.locator(".smart-watch-rule").first();
        await rule.locator("[data-rule-field=category]").selectOption("تست کشش");
        await rule.locator("[data-rule-field=type]").selectOption("TENSILE_VALUE");
        await rule.locator("[data-rule-field=option]").selectOption("YS");
        await rule.locator("[data-rule-field=operator]").selectOption("GTE");
        await rule.locator("[data-rule-field=value]").fill("۲۵۰");
        await editor.locator("[data-watch-action=add-group]").first().click();
        await editor.locator(".smart-watch-rule").last().locator("[data-rule-field=type]").selectOption("ARCHIVED");
        assert((await editor.locator("[data-watch-summary]").textContent()).includes("250"));
        await screenshot("06-rule-builder");
        await page.setViewportSize({ width: 390, height: 844 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
        await screenshot("07-rule-builder-mobile");
        await page.setViewportSize({ width: 1440, height: 900 });
        await editor.getByRole("button", { name: "ثبت پایش" }).click();
        await page.locator("#nested-modal-body .smart-watch-detail").waitFor();
        await page.locator("#nested-modal-close").click();
        await page.locator("#modal-close").click();

        await page.locator('.nav-btn[data-section=tracking]').click();
        await page.locator("#tracking-table-body tr[data-piece-id]").first().waitFor();
        await page.locator("#tracking-watched-by-me").check();
        await page.locator("[data-watch-row] .is-watched").first().waitFor();
        await page.locator("#tracking-watched-by-me").uncheck();
        await page.locator(".row-select-checkbox").nth(0).check();
        await page.locator(".row-select-checkbox").nth(1).check();
        await screenshot("08-tracking");
        await page.locator("#btn-bulk-smart-watch").click();
        const batch = page.locator("#modal-body .smart-watch-editor");
        await batch.locator("[name=title]").fill("پایش گروهی قطعات");
        await batch.locator("[name=scope][value=AT_LEAST]").check();
        await screenshot("09-batch");
        assert.deepEqual(errors, []);
        console.log("Smart Watch browser flow passed");
    } finally {
        await browser.close();
    }
})().catch((error) => { console.error(error); process.exitCode = 1; });
