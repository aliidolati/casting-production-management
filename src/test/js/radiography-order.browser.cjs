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
        for (const script of ['radiography.js', 'radiography-stamps.js', 'radiography-report.js', 'radiography-workflow.js']) {
            await page.addScriptTag({ path: path.join(staticRoot, 'js', script) });
        }
        // Exercise the same header on multiple pages, including the print copy and saved versions.
        await page.evaluate(() => {
            const fixture = document.getElementById('fixture');
            const meta = {editable:true, projectCode:'P245', rowNum:12, pieceNumber:37, date:'1405/10/03'};
            const lines = Array.from({length:25}, (_,i) => ({templateLineId:String(i),courseCode:'C'+i}));
            Object.assign(RT_COMPANY, {name:'شرکت نمونه',logo:'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><circle r="120" cx="150" cy="150"/></svg>'});
            buildSheetPages(fixture, {lines, renderHeader:i=>renderSheetHeader(meta,i),
                renderRow:(line,i)=>renderRadiographyReportLineRow(line,i,false)});
            attachSheetMetaSync(fixture);
            window.print = () => {};
        });
        assert.ok(await page.locator('.rt-page').count() > 1);
        await page.locator('[data-field=reportNumber]').first().fill('RT-0528');
        assert.equal(await page.locator('[data-field=reportNumber]').last().inputValue(),'RT-0528');
        for (const media of ['screen','print']) {
            if (media === 'print') {
                await page.evaluate(() => printRadiographyPages(document.getElementById('fixture')));
                await page.emulateMedia({media});
            }
            const root = media === 'print' ? '#rt-print-root' : '#fixture';
            const valid = await page.locator(root+' .rt-sheet-top').evaluateAll(async headers => {
                if (headers.length < 2) return false;
                for (const h of headers) {
                    const one = selector => h.querySelector(selector);
                    const rect = selector => one(selector).getBoundingClientRect();
                    const logo = one('.rt-company img');
                    await logo.decode();
                    if (!(rect('.rt-sheet-brand').x < rect('.rt-sheet-title').x &&
                        rect('.rt-sheet-title').x < rect('.rt-sheet-meta').x &&
                        Math.abs(rect('.rt-company').height/rect('.rt-sheet-brand').height - 0.75) < 0.01 &&
                        rect('.rt-company img').bottom <= rect('.rt-piece-ref').top &&
                        one('.rt-piece-ref').textContent === 'P245 12 37')) return false;
                    const values = h.querySelectorAll('.rt-sheet-meta input, .rt-print-value, .rt-fixed-standard strong');
                    if (values.length !== 4 || ![...values].every(v => getComputedStyle(v).textAlign === 'left' &&
                        getComputedStyle(v).direction === 'ltr' && v.scrollWidth <= v.clientWidth+1)) return false;
                    if ((values[1].value ?? values[1].textContent) !== 'RT-0528') return false;
                }
                return true;
            });
            assert.ok(valid, 'Header layout on '+media);
        }
        await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
        await page.emulateMedia({media:'screen'});
        const refs = await page.evaluate(() => {
            const fixture = document.getElementById('fixture');
            Object.assign(RT_COMPANY, {name:'',logo:''});
            rwBuildDocumentPages(fixture, {projectCode:'P245',rowNum:14,pieceNumber:39,
                reports:[{rowNum:12,pieceNumber:37},{}]});
            return [...fixture.querySelectorAll('.rt-piece-ref')].map(e=>e.textContent);
        });
        assert.deepEqual(refs,['P245 12 37','P245 14 39']);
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
