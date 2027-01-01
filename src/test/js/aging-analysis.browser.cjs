const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { chromium } = require("playwright");

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true, deviceScaleFactor: 1.4 });
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto("http://127.0.0.1:18088");
        await page.locator("#input-login-username").fill("aging-demo");
        await page.locator("#input-login-password").fill("Synthetic-Aging-Only1");
        await page.locator("#form-login button[type=submit]").click();
        await page.locator("#app-shell").waitFor();
        await page.locator("#dashboard-tab-btn-reports").click();
        await page.locator("#btn-dashboard-aging-analysis").click();
        await page.locator("#aging-export:enabled").waitFor();
        assert.equal(await page.locator(".aging-kpi").count(), 8);
        await page.locator("#aging-breakdown").selectOption("hours");
        assert.equal(await page.locator("#aging-outcomes tbody tr").count(),3);
        await page.locator("#aging-breakdown").selectOption("round");
        assert.equal(await page.locator(".aging-chart-svg").count(), 5);
        assert.ok(await page.locator('#aging-table-body tr[data-status="UNUSUAL"]').count() >= 3);

        const target = page.locator('article[data-chart="duration"] rect.aging-hit').last();
        await target.scrollIntoViewIfNeeded();
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        await target.hover();
        await page.locator("#aging-tooltip").getByText("شماره تست قبل / بعد").waitFor();
        await page.locator("#aging-table-body button[data-detail]").first().click();
        await page.locator(".aging-detail").waitFor();
        assert.match(await page.locator(".aging-detail").innerText(), /تعداد نمونه قبل/);
        await page.locator("#modal-close").click();
        await page.locator('article[data-chart="duration"] rect.aging-hit').last().click();
        await page.locator("#modal-body .profile-info-grid").waitFor();
        await page.locator("#modal-close").click();

        const loaded = () => page.waitForResponse(response => response.url().includes("/api/aging-analysis/summary") && response.ok());
        const compare = page.waitForResponse(response => response.url().includes("measuredOnly=true") && response.ok());
        await page.locator("#aging-compare-next").click();
        await compare;
        await page.locator("#aging-compare-state").getByText(/۷ تا/).waitFor();
        let response = loaded();
        await page.locator('#aging-metrics [data-metric="Q"]').click();
        await response;
        await page.locator('article[data-chart="duration"] h4 bdi').getByText("Q",{exact:true}).waitFor();
        response = loaded();
        await page.locator('#aging-metrics [data-metric="YS"]').click();
        await response;

        await page.locator('#aging-distribution [data-distribution="box"]').click();
        assert.equal(await page.locator('[aria-label="نمودار جعبه‌ای گروه‌ها"]').count(), 1);
        await page.locator('#aging-distribution [data-distribution="histogram"]').click();

        await page.locator('[data-chart="duration"] [data-zoom="in"]').click();
        await page.locator('[data-chart="duration"] [data-zoom="reset"]').click();
        response = loaded();
        await page.locator("#aging-period").selectOption("MONTH");
        await response;
        response = loaded();
        await page.locator("#aging-period").selectOption("WEEK");
        await response;

        const sorted = page.waitForResponse(res => res.url().includes("sort=DELTA_YS") && res.ok());
        await page.locator('#aging-table-head [data-sort="DELTA_YS"]').click();
        await sorted;
        await page.locator('#aging-table-head th[aria-sort="ascending"] [data-sort="DELTA_YS"]').waitFor();
        const restored = page.waitForResponse(res => res.url().includes("sort=DATE") && res.ok());
        await page.locator('#aging-table-head [data-sort="DATE"]').click();
        await restored;

        await page.locator("#aging-filters [name=minHours]").fill("۱");
        await page.locator("#aging-filters [name=maxHours]").fill("۱");
        await page.locator("#aging-filters [name=unusualOnly]").check();
        response = loaded();
        await page.locator('#aging-filters button[type=submit]').click();
        await response;
        await page.locator("#aging-export:enabled").waitFor();
        const downloaded = page.waitForEvent("download");
        await page.locator("#aging-export").click();
        const file = await downloaded;
        const csv = await fs.readFile(await file.path(), "utf8");
        assert.ok(csv.startsWith("\ufeff"));
        assert.match(csv, /P-104/);
        assert.doesNotMatch(csv, /P-218/);
        const rowCount = csv.trimEnd().split("\r\n").length - 1;
        assert.ok(rowCount >= 1 && rowCount < 15);

        response = loaded();
        await page.locator("#aging-reset").click();
        await response;
        await page.locator("#aging-export:enabled").waitFor();
        const allDownloaded = page.waitForEvent("download");
        await page.locator("#aging-export").click();
        const allFile = await allDownloaded;
        const allCsv = await fs.readFile(await allFile.path(), "utf8");
        assert.equal(allCsv.trimEnd().split("\r\n").length - 1, 105);
        await page.locator("#aging-export:enabled").waitFor();

        await page.evaluate(() => {
            const heading = document.querySelector(".aging-heading");
            const label = document.createElement("span");
            label.className = "aging-card form-hint";
            label.textContent = "داده‌های آزمایشی";
            heading.replaceChild(label, document.getElementById("aging-back"));
            window.scrollTo(0,0);
        });
        await page.evaluate(() => document.fonts.ready);
        if (process.env.AGING_SCREENSHOT) await page.screenshot({path:process.env.AGING_SCREENSHOT, fullPage:true});
        await page.setViewportSize({width:390,height:844});
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        assert.deepEqual(errors, []);
        console.log("Aging report charts, details, profile, sorting, filters, full CSV and mobile browser passed.");
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
