const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

// Run directly with Node; no server, datasource or runtime credentials are used.
(async () => {
    const browser = await chromium.launch({
        executablePath: process.env.CHROME_BIN, headless: true,
    });
    try {
        const page = await browser.newPage();
        const staticRoot = path.resolve(__dirname, '../../main/resources/static');
        await page.setContent('<html dir="rtl"><head></head><body><div id="fixture"></div></body></html>');
        await page.addStyleTag({ path: path.join(staticRoot, 'css/style.css') });
        await page.evaluate(() => {
            window.escapeHtml = value => String(value).replaceAll('&', '&amp;')
                .replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
                .replaceAll("'", '&#39;');
        });
        for (const script of ['radiography.js', 'radiography-stamps.js', 'radiography-report.js']) {
            await page.addScriptTag({ path: path.join(staticRoot, 'js', script) });
        }
        for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: 900 });
            for (const media of ['screen', 'print']) {
                await page.emulateMedia({ media });
                for (const first of ['ابعادی', 'ماسه ریزی', 'CR']) {
                    for (const second of ['F.M.M', 'ابعادی']) {
                      for (const located of [false, true]) {
                        const result = await page.evaluate(({ first, second, located }) => {
                            const defect = {
                                id: 'synthetic', reportLineId: 'synthetic-line', defectType: first,
                                welded: true, positions: located ? [{ startCm: 'L4', endCm: 'L4' }] : [],
                                secondDefect: { defectType: second, correctiveAction: 'OK' },
                            };
                            document.getElementById('fixture').innerHTML =
                                '<div class="rt-chain-text">' + formatDefectChainHtml(defect) + '</div>' +
                                '<table class="rt-sheet-table"><tr><td class="rt-defect-cell"><div class="rt-defect-list">' +
                                renderReportDefectChip(defect, true) + '</div></td></tr></table>' +
                                renderDefectsList([defect], false);
                            return [...document.querySelectorAll('.rt-chain-inline')].map(chain => {
                                const steps = [...chain.querySelectorAll('bdi')];
                                return {
                                    text: chain.textContent,
                                    steps: steps.map(el => el.textContent),
                                    lefts: steps.map(el => el.getBoundingClientRect().left),
                                };
                            });
                        }, { first, second, located });
                        assert.equal(result.length, 3);
                        for (const chain of result) {
                            const head = (located ? '(L4) ' : '') + first;
                            assert.deepEqual(chain.steps, [head, 'جوش', second, 'OK']);
                            assert.equal(chain.text, head + ' → جوش → ' + second + ' → OK');
                            assert.ok(chain.lefts.every((left, i) => i === 0 || left > chain.lefts[i - 1]),
                                JSON.stringify({ width, media, first, second, chain }));
                        }
                      }
                    }
                }
            }
        }
        // Escaping still applies to custom defect names and positions in both consumers.
        assert.equal(await page.evaluate(() => {
            const defect = { id: 'test', reportLineId: 'line', defectType: 'OTHER',
                defectTypeCustom: '<img src=x onerror=alert(1)>', welded: true,
                positions: [{ startCm: '<script>bad</script>' }] };
            document.getElementById('fixture').innerHTML = formatDefectChainHtml(defect) +
                renderReportDefectChip(defect, false);
            return document.querySelectorAll('#fixture img, #fixture script').length;
        }), 0);
        await page.emulateMedia({ media: 'screen' });
        await page.evaluate(() => {
            window.openNestedModal = (_title, html) => { document.getElementById('fixture').innerHTML = html; };
            window.closeNestedModal = () => {};
            window.showToast = () => {};
            window.reloadRadiographyReportModal = async () => {};
            window.saveReportQuietly = async () => ({ lines: [{ templateLineId: 'line', id: 'saved-line' }] });
            window.RadiographyDefectAPI = { create: async (pieceId, payload) => { window.sent = { pieceId, payload }; } };
            RadiographyReportState.piece = { id: 'synthetic-piece' };
            showReportLineDefectForm('line', 'C1');
        });
        assert.equal(await page.locator('#rt-defect-entry-mode').inputValue(), 'STRUCTURED');
        await page.locator('#rt-defect-entry-mode').selectOption('FREE_TEXT');
        assert.equal(await page.locator('.rt-welded').isVisible(), false);
        const freeText = '  L4 → بررسی\n<img src=x>  ';
        await page.locator('#rt-defect-free-text').fill(freeText);
        await page.locator('#rt-text-welded').check();
        assert.equal(await page.locator('#rt-chain-text').textContent(), freeText);
        await page.locator('#rt-text-defect-type').selectOption('F.M.L');
        await page.locator('button[type=submit]').click();
        assert.deepEqual(await page.evaluate(() => window.sent), {
            pieceId: 'synthetic-piece',
            payload: { reportLineId: 'saved-line', entryMode: 'FREE_TEXT', freeText, welded: true, defectType: 'F.M.L', defectTypeCustom: null },
        });
        await page.evaluate((freeText) => showReportLineDefectForm('line', 'C1',
            { id: 'text', entryMode: 'FREE_TEXT', freeText, welded:true, defectType: 'F.M.L' }), freeText);
        assert.equal(await page.locator('#rt-text-welded').isChecked(), true);
        assert.equal(await page.locator('#rt-defect-free-text').inputValue(), freeText);
        assert.equal(await page.locator('#rt-text-defect-type').inputValue(), 'F.M.L');
        assert.equal(await page.locator('.rt-welded').isVisible(), false);

        const reportText = Array.from({ length: 104 }, (_, i) => `سطر ${i} <ردیف> 🙂`).join('\n');
        for (const media of ['screen', 'print']) {
            await page.emulateMedia({ media });
            const result = await page.evaluate((reportText) => {
                const lines = [{ id: 'line', templateLineId: 'template-line', courseCode: 'C1',
                    defects: [{ id: 'text', entryMode: 'FREE_TEXT', freeText: reportText, welded:true }] }];
                const fixture = document.getElementById('fixture');
                buildSheetPages(fixture, { lines, renderHeader: () => '', renderRow: (line, index) => renderRadiographyReportLineRow(line, index, true) });
                const pages = [...fixture.querySelectorAll('.rt-page-table-wrap')];
                return {
                    pages: pages.length,
                    fits: pages.every(wrap => wrap.scrollHeight <= wrap.clientHeight + 1),
                    text: [...fixture.querySelectorAll('.rt-free-text')].map(el => el.textContent).join(''),
                };
            }, reportText);
            assert.ok(result.pages > 1);
            assert.ok(result.fits);
            assert.equal(result.text, reportText);
        }
        await page.emulateMedia({media:'screen'});
        await page.evaluate(() => {
            window.AuthState = {user:{id:'me'}};
            window.hasPermission = () => false;
            window.taskFormatDateTime = () => '';
            window.actions = [];
            window.RadiographyStampAPI = {
                decide: async (...args) => window.actions.push(args),
                remove: async (...args) => window.actions.push(args)
            };
            const line = {id:'line', templateLineId:'t1', courseCode:'C1', reviewRevision:3,
                courseReview:{state:'APPROVED', userId:'me', code:'AD', name:'Tester', taskId:'task'}};
            const report = {pieceId:'piece', id:'report', templateId:'t', lines:[line], qualityStamp:{userId:'me'}};
            Object.assign(RadiographyReportState, {piece:{id:'piece'}, reports:[report], selectedTemplateId:'t'});
            const fixture = document.getElementById('fixture');
            fixture.innerHTML = rtFooterButtons(false) +
                '<table><tr data-template-line-id="t1"><td>' + rtCourseMarkup(line,true,false) + '</td></tr></table>';
            rtBindStamps(fixture);
        });
        await page.locator('.rt-more').click();
        await page.locator('[data-action=REMOVE]').click();
        assert.match(await page.locator('dialog form').textContent(), /دوباره/);
        await page.locator('dialog button[type=submit]').click();
        await page.evaluate(() => {
            window.hasPermission = () => true;
            window.isManager = () => true;
            document.getElementById('fixture').insertAdjacentHTML('beforeend', '<div id="rt-pages"><input class="rt-iqi-real" value="10"></div>');
        });
        await page.locator('.rt-iqi-real').fill('12');
        await page.locator('[data-rt-sign=MANAGER]').click();
        await page.locator('dialog[open] [data-confirm]').click();
        assert.match(await page.locator('dialog[open] [role=alert]').textContent(), /ذخیره/);
        await page.locator('dialog[open] [data-dismiss]').click();
        await page.locator('.rt-iqi-real').fill('10');
        await page.locator('[data-rt-sign=MANAGER]').click();
        await page.locator('dialog[open] [data-confirm]').click();
        assert.deepEqual(await page.evaluate(() => window.actions), [
            ['piece','line',{action:'REMOVE',revision:3}], ['piece','report','MANAGER']
        ]);
        console.log('Radiography passed: structured order, welded free text, pagination, escaping, stamp removal.');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
