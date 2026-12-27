const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
    const browser = await chromium.launch(process.env.CHROME_BIN ? {executablePath: process.env.CHROME_BIN} : {channel: 'chrome'});
    const output = path.resolve(__dirname, '../../../target/radiography-browser');
    fs.mkdirSync(output, { recursive: true });
    const errors = [];
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    const expected = ['F.M.M', 'F.M.L', 'F.M', 'S.P', 'S.C', 'CR', 'G.H', 'G.P.R', 'G.P.E', 'VT', 'C.S', 'M.R', 'ماسه ریزی', 'ابعادی', 'OTHER'];
    async function save() {
        await page.locator('#form-rt-line-defect button[type=submit]').click();
        await page.locator('#form-rt-line-defect').waitFor({ state: 'detached' });
        await page.locator('.rt-defect-chip').first().waitFor();
    }
    async function edit() {
        await page.locator('.rt-defect-chip').first().click();
        await page.locator('#form-rt-line-defect').waitFor();
    }
    async function stored() {
        return page.evaluate(async id => (await RadiographyReportAPI.getByPiece(id))[0], process.env.RADIOGRAPHY_PIECE);
    }
    try {
        await page.goto(process.env.RADIOGRAPHY_BASE);
        await page.locator('#input-login-username').fill(process.env.RADIOGRAPHY_ADMIN);
        await page.locator('#input-login-password').fill(process.env.RADIOGRAPHY_PASSWORD);
        await page.locator('#form-login button[type=submit]').click();
        await page.locator('#app-shell').waitFor({ state: 'visible' });
        await page.evaluate(async id => {
            const piece = await PieceAPI.getById(id);
            const template = await RadiographyReportAPI.createTemplate(piece.pieceDefinitionId, {
                name: 'قالب آزمایشی', lines: [{ courseCode: 'C1', imageCount: '1', th: '10' }],
            });
            await RadiographyReportAPI.save(id, { templateId: template.id, lines: [{ templateLineId: template.lines[0].id, result: 'RS' }] });
            await openRadiographyReportModal(piece);
        }, process.env.RADIOGRAPHY_PIECE);
        await page.locator('.rt-more').first().click();
        await page.locator('.btn-rt-add-defect').first().click();
        await page.locator('.rt-pos-start').fill('L4');
        await page.locator('#btn-rt-pos-add').click();
        await page.locator('.rt-pos-start').fill('L5');
        await page.locator('.rt-pos-end').fill('L7');
        await page.locator('#btn-rt-pos-add').click();
        await page.locator('.rt-pos-start').fill(' L4 ');
        await page.locator('#btn-rt-pos-add').click();
        assert.match(await page.locator('#rt-defect-form-error').innerText(), /قبلاً اضافه شده/);
        await page.locator('#rt-pos-list [data-act="edit"]').nth(1).click();
        await page.locator('.rt-pos-end').fill('L8');
        await page.locator('#btn-rt-pos-add').click();
        assert.match(await page.locator('#rt-pos-list').innerText(), /L5-L8/);
        assert.deepEqual(await page.locator('.rt-defect-type option').evaluateAll(nodes => nodes.map(n => n.value).filter(Boolean)), expected);
        await page.locator('.rt-defect-type').selectOption('OTHER');
        await page.locator('#rt-defect-custom').fill('عیب <آزمایشی> & "خاص"');
        await page.locator('.rt-action-1').selectOption('OPPOSITE_HATCH_SHADOW');
        assert.match(await page.locator('#rt-chain-text').innerText(), /سایه دریچه رو به رو/);
        await page.locator('.rt-action-1').selectOption('THICKNESS_MEASUREMENT');
        assert.match(await page.locator('.rt-action-1 option:checked').innerText(), /ضخامت مجاز/);
        await page.locator('.rt-welded').check();
        await page.locator('#btn-rt-add-second').click();
        await page.locator('#form-rt-line-defect button[type=submit]').click();
        assert.match(await page.locator('#rt-defect-form-error').innerText(), /نتیجه بررسی مجدد/);
        await page.locator('#rt-review-mode').selectOption('RESHOOT_OK');
        assert.equal(await page.locator('#rt-second-section').isVisible(), false);
        assert.match(await page.locator('#rt-chain-text').innerText(), /ریشوت → ضخامت مجاز → جوش → OK/);
        const labels = await page.locator('#rt-chain-visual').innerText();
        assert.ok(labels.indexOf('ریشوت') < labels.indexOf('جوش'));
        assert.equal(await page.locator('#rt-chain-visual آزمایشی').count(), 0);
        await page.screenshot({ path: path.join(output, 'review-desktop.png'), fullPage: true });
        await save();
        let report = await stored();
        assert.equal(report.lines[0].result, 'RS');
        assert.equal(report.lines[0].defects[0].reshootOk, true);
        assert.equal(report.lines[0].defects[0].secondDefect, null);
        assert.equal(report.lines[0].defects[0].defectTypeCustom, 'عیب <آزمایشی> & "خاص"');
        assert.deepEqual(report.lines[0].defects[0].positions, [{ startCm: 'L4', endCm: 'L4' }, { startCm: 'L5', endCm: 'L8' }]);
        await page.reload();
        await page.locator('#app-shell').waitFor({ state: 'visible' });
        await page.evaluate(async id => openRadiographyReportModal(await PieceAPI.getById(id)), process.env.RADIOGRAPHY_PIECE);
        await edit();
        assert.equal(await page.locator('#rt-review-mode').inputValue(), 'RESHOOT_OK');
        assert.equal(await page.locator('#rt-defect-custom').inputValue(), 'عیب <آزمایشی> & "خاص"');
        await page.locator('#rt-pos-list [data-act="edit"]').first().click();
        assert.equal(await page.locator('.rt-pos-start').inputValue(), 'L4');
        assert.equal(await page.locator('.rt-pos-end').inputValue(), '');
        await page.locator('#btn-rt-pos-add').click();
        await page.locator('#rt-review-mode').selectOption('SECOND_DEFECT');
        assert.deepEqual(await page.locator('.rt-defect2-type option').evaluateAll(nodes => nodes.map(n => n.value).filter(Boolean)), expected);
        await page.locator('.rt-defect2-type').selectOption('OTHER');
        await page.locator('#rt-defect2-custom').fill('عیب دوم دلخواه');
        await page.locator('.rt-action-2').selectOption('OPPOSITE_HATCH_SHADOW');
        await save();
        report = await stored();
        assert.equal(report.lines[0].defects[0].reshootOk, false);
        assert.equal(report.lines[0].defects[0].secondDefect.correctiveActionLabel, 'سایه دریچه رو به رو');
        assert.equal(report.lines[0].defects[0].secondDefect.defectTypeCustom, 'عیب دوم دلخواه');
        await edit();
        await page.locator('#rt-review-mode').selectOption('RESHOOT_OK');
        await page.locator('.rt-action-1').selectOption('');
        await save();
        report = await stored();
        assert.equal(report.lines[0].defects[0].secondDefect, null);
        // Verify the actual print stylesheet and generated PDF with the saved reshoot chain.
        await page.evaluate(() => {
            window.print = () => {};
            printRadiographyPages(document.getElementById('rt-pages'));
        });
        await page.emulateMedia({ media: 'print' });
        await page.locator('#rt-print-root').waitFor({ state: 'visible' });
        assert.match(await page.locator('#rt-print-root .rt-tech-table').first().innerText(), /G\.P\.R \/ G\.P\.E/);
        assert.match(await page.locator('#rt-print-root').innerText(), /ریشوت → جوش → OK/);
        assert.match(await page.locator('#rt-print-root').innerText(), /\(L4\)\(L5-L8\)/);
        await page.screenshot({ path: path.join(output, 'report-print.png'), fullPage: true });
        await page.pdf({ path: path.join(output, 'report.pdf'), format: 'A4', landscape: true, printBackground: true });
        await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
        await page.emulateMedia({ media: 'screen' });
        await page.setViewportSize({ width: 390, height: 844 });
        await edit();
        assert.equal(await page.locator('#rt-review-mode').inputValue(), 'RESHOOT_OK');
        assert.match(await page.locator('#rt-pos-list').innerText(), /L4/);
        const overflow = await page.locator('#form-rt-line-defect').evaluate(el => el.scrollWidth > el.clientWidth + 2);
        assert.equal(overflow, false);
        await page.screenshot({ path: path.join(output, 'review-mobile.png'), fullPage: true });
        await page.locator('#btn-rt-remove-second').click();
        await save();
        report = await stored();
        assert.equal(report.lines[0].defects[0].reshootOk, false);
        assert.equal(report.lines[0].defects[0].secondDefect, null);
        assert.equal(report.lines[0].result, 'RS');
        // Profile preview, multipart upload, touch-sized viewport and the actual print copy.
        await page.evaluate(async () => { closeModal(); await openProfile(AuthState.user.id); });
        await page.locator('[aria-controls="profile-signature-region"]').click();
        const png = await page.evaluate(() => {
            const canvas = document.createElement('canvas');
            canvas.width = 480;
            canvas.height = 190;
            const c = canvas.getContext('2d');
            c.strokeStyle = c.fillStyle = '#184595';
            c.lineWidth = 6;
            c.strokeRect(6, 6, 468, 178);
            c.strokeRect(16, 16, 448, 158);
            c.textAlign = 'center';
            c.font = 'bold 68px sans-serif';
            c.fillText('QC  •  RT', 240, 95);
            c.font = 'bold 38px sans-serif';
            c.fillText('SAMPLE  01', 240, 148);
            return canvas.toDataURL();
        });
        await page.locator('#rw-signature-file').setInputFiles({
            name: 'sample.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64')
        });
        const editor = page.locator('.rw-editor');
        const image = editor.locator('img');
        await image.waitFor();
        await editor.locator('select').selectOption({label:'کنترل کیفیت'});
        await editor.locator('summary').click();
        const area = editor.locator('.rt-sheet-footer');
        assert.equal(await area.locator('.rt-sign-block').count(), 5);
        await area.scrollIntoViewIfNeeded();
        const touch = await context.newCDPSession(page);
        const box = await image.boundingBox();
        const point = dx => [{x:box.x + box.width / 2 + dx, y:box.y + box.height / 2}];
        await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:point(0)});
        await touch.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:point(-85)});
        await touch.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
        assert.ok(Number(await editor.locator('[name=x]').inputValue()) < 3000);
        await editor.locator('[name=rotation]').fill('15');
        await editor.locator('[name=scale]').fill('200');
        await editor.locator('[name=x]').fill('10000');
        await editor.locator('[name=y]').fill('0');
        assert.ok(await image.evaluate(i => {
            const a = i.getBoundingClientRect(), b = i.closest('.rt-sheet-footer').getBoundingClientRect();
            return a.left > b.left + b.width * 0.8 && Math.abs(a.top - b.top) < 0.1 &&
                a.right <= b.right + 0.1 && a.bottom <= b.bottom + 0.1;
        }));
        await editor.locator('[data-reset]').click();
        assert.equal(await editor.locator('.rw-on-footer').count(), 0);
        await editor.locator('[data-zoom]').click();
        assert.ok(await editor.locator('.rw-paper').evaluate(e => e.scrollWidth > e.clientWidth));
        const paper = editor.locator('.rw-paper');
        const before = await paper.evaluate(e => e.scrollLeft);
        const zoomBox = await paper.boundingBox();
        const swipe = x => [{x: zoomBox.x + x, y: zoomBox.y + 45}];
        await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:swipe(60)});
        await touch.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:swipe(170)});
        await touch.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
        assert.ok(Math.abs(await paper.evaluate(e => e.scrollLeft) - before) > 50);
        assert.equal(await editor.locator('.rw-on-footer').count(), 0);
        await editor.locator('[data-zoom]').click();
        await editor.locator('[name=rotation]').fill('-8');
        await editor.locator('[name=scale]').fill('180');
        await editor.locator('[name=opacity]').fill('74');
        assert.equal(await image.evaluate(i => i.style.opacity), '0.74');
        assert.equal(await editor.locator('.rw-stamp-info').evaluate(i => getComputedStyle(i).opacity), '1');
        assert.ok(await editor.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
        await editor.screenshot({path: path.join(output, 'stamp-mobile.png')});
        await page.setViewportSize({width: 1440, height: 1000});
        await area.scrollIntoViewIfNeeded();
        const rect = await area.boundingBox();
        const mark = await image.boundingBox();
        const info = await editor.locator('.rw-stamp-info').boundingBox();
        await page.mouse.move(mark.x + mark.width / 2, mark.y + mark.height / 2);
        await page.mouse.down();
        await page.mouse.move(rect.x + rect.width * 0.83, rect.y + rect.height * 0.39);
        await page.mouse.up();
        assert.ok(Number(await editor.locator('[name=x]').inputValue()) > 8000);
        assert.deepEqual(await editor.locator('.rw-stamp-info').boundingBox(), info);
        assert.ok(await image.evaluate(i => i.getBoundingClientRect().top <
            i.closest('.rt-sign-row').getBoundingClientRect().top));
        await editor.locator('select').selectOption({label:'مفسر'});
        assert.equal(await editor.locator('.rw-on-footer').count(), 0);
        await area.click({position:{x:rect.width * 0.09, y:rect.height * 0.74}});
        await editor.locator('select').selectOption({label:'کنترل کیفیت'});
        await page.waitForFunction(() => document.querySelector('.rw-editor img')?.style.opacity === '0.74');
        const previewStyle = await image.getAttribute('style');
        await page.locator('.rw-signature-card').screenshot({path: path.join(output, 'stamp-profile.png')});
        await editor.locator('[data-save]').click();
        await page.locator('#rw-signature-remove').waitFor();
        const status = await page.evaluate(() => SignatureAPI.get());
        assert.equal(status.dataUrl, png);
        assert.equal(status.layout.rotation, -8);
        assert.ok(status.layout.qualityPosition.x > 8000 && status.layout.interpreterPosition.x < 1100);
        await page.evaluate(async () => {
            const saved = await SignatureAPI.get();
            const sample = {signatureDataUrl:saved.dataUrl, layout:saved.layout, approverName:'آزمایشی', approvedAt:new Date().toISOString()};
            const sheet = document.createElement('div');
            document.body.append(sheet);
            buildSheetPages(sheet, {lines:[], renderHeader:()=>'', renderRow:()=>'',
                footerStamps:rwStampsMap(['INTERPRETER','MANAGER'].map(type => ({...sample,type})))});
            window.print = () => {window.stampPrintReady = true;};
            printRadiographyPages(sheet);
            sheet.remove();
        });
        await page.waitForFunction(() => window.stampPrintReady);
        await page.emulateMedia({media:'print'});
        const footer = page.locator('#rt-print-root .rt-sheet-footer');
        assert.equal(await footer.locator('img').count(), 2);
        assert.doesNotMatch(await footer.innerText(), /APPROVED|تأیید شد/);
        assert.equal(await footer.locator('[data-position=qualityPosition]').getAttribute('style'), previewStyle);
        for (const copy of await footer.locator('img').all()) {
            const pos = await copy.evaluate(i => {
                const f = i.closest('.rt-sheet-footer').getBoundingClientRect(), r = i.getBoundingClientRect();
                return {key:i.dataset.position, x:(r.left + r.width / 2 - f.left) / f.width,
                    y:(r.top + r.height / 2 - f.top) / f.height};
            });
            assert.ok(Math.abs(pos.x - status.layout[pos.key].x / 10000) < 0.002);
            assert.ok(Math.abs(pos.y - status.layout[pos.key].y / 10000) < 0.002);
        }
        await footer.screenshot({path: path.join(output, 'stamp-print.png')});
        await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
        await page.emulateMedia({media:'screen'});
        await page.locator('#rw-signature-remove').click();
        await page.locator('#task-confirm-ok').click();
        await image.waitFor({state:'detached'});
        assert.equal((await page.evaluate(() => SignatureAPI.get())).present, false);
        assert.deepEqual(errors, []);
        console.log('Radiography browser smoke passed: text points/ranges, reshoot before welding, desktop/mobile, persistence, print.');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
