const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
function browser() {
    const nodes=new Map();
    const element=id=>{
        if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',style:{},listeners:{},
            querySelectorAll(){return []},addEventListener(type,fn){this.listeners[type]=fn},classList:{add(){},remove(){},toggle(){}}});
        return nodes.get(id);
    };
    const context=vm.createContext({document:{getElementById:element,addEventListener(){}},window:{addEventListener(){}},localStorage:{},console,
        escapeHtml:value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')});
    for(const name of ['auth.js','radiography.js','radiography-report.js','radiography-workflow.js','tensile.js'])
        vm.runInContext(fs.readFileSync(path.join(__dirname,'../../main/resources/static/js',name),'utf8'),context);
    return {run:source=>vm.runInContext(source,context),element};
}
test('pending report and defect locks exempt manager but not admin',()=>{
    const {run}=browser();
    run('AuthState.user={role:"ADMIN",permissions:["MANAGE_RADIOGRAPHY_DEFECTS"]};RadiographyReportState.reports=[{status:"PENDING_MANAGER_APPROVAL"}];RadiographyState.canEditReport=false;');
    assert.equal(run('canFillRadiographyReport()'),false);assert.equal(run('canEditRadiographyDefects()'),false);
    run('AuthState.user={role:"MANAGER",permissions:[]}');
    assert.equal(run('canFillRadiographyReport()'),true);assert.equal(run('canEditRadiographyDefects()'),true);
});
test('final approval UI refuses self approval when server capability is false',async()=>{
    const {run}=browser();
    await assert.rejects(run('rwManagerApprove({permissions:{canApprove:false}}, {})'),/تأیید نهایی/);
});
async function dispositionFixture(piece, testRow, tests=[testRow]) {
    const fixture=browser();const {run}=fixture;
    run(`globalThis.openModal=(title,html)=>{globalThis.modalHtml=html};globalThis.showToast=message=>{globalThis.lastToast=message};
        globalThis.attachPersianDatePicker=()=>{};globalThis.isoToJalaliString=value=>value;
        globalThis.renderTensileSamplesTable=()=>"";globalThis.formatTensileNumber=value=>value;
        globalThis.parseOptionalNumber=value=>value===""?null:Number(value);
        globalThis.requestScrapDetails=()=>{throw new Error("Historical edit must not request scrap")};
        globalThis.PieceAPI={getById:async()=>({id:"p"})};globalThis.openTensileModal=async()=>{};
        globalThis.TensileTestAPI={getByPiece:async()=>${JSON.stringify(tests)},saveDisposition:async(id,data)=>{globalThis.savedDecision={id,data}}};`);
    await run(`openTensileDispositionModal(${JSON.stringify(piece)},${JSON.stringify(testRow.id)})`);
    return fixture;
}
test('historical edit exposes record-only save and never requests a movement or scrap reason',async()=>{
    const row={id:'old',testIndex:1,disposition:{dispositionDate:'2026-11-01',nextStage:'AGING',inspectionResult:'REJECTED'}};
    const {run,element}=await dispositionFixture({id:'p',currentStage:'READY'},row);
    assert.match(run('modalHtml'), /data-apply-movement="false">ذخیره اصلاحات/);
    assert.match(run('modalHtml'), /data-apply-movement="true" disabled>ذخیره و انتقال/);
    element('disposition-next-stage').value='SCRAP';element('disposition-inspection').value='REJECTED';
    await element('form-tensile-disposition').listeners.submit({preventDefault(){},submitter:{dataset:{applyMovement:'false'}}});
    assert.equal(run('savedDecision.data.applyStageMove'),false);assert.equal(run('savedDecision.data.nextStage'),'SCRAP');
    assert.ok(run('lastToast.includes("مرحله قطعه تغییر نکرد")'));
});
test('all tests of an active tensile piece show both save actions', async () => {
    const decision = {dispositionDate: '2026-11-01', nextStage: 'NEXT_TENSILE', inspectionResult: 'REJECTED'};
    const piece = {id: 'p', currentStage: 'TENSILE'};
    const old = {id: 'old', testIndex: 1};
    const latest = {id: 'latest', testIndex: 2};

    for (const selected of [old, latest]) {
        for (const disposition of [null, decision]) {
            const row = {...selected, disposition};
            const tests = [old, latest].map(item => item.id === row.id ? row : item);
            const {run, element} = await dispositionFixture(piece, row, tests);
            assert.match(run('modalHtml'), /data-apply-movement="false">ذخیره اصلاحات/);
            assert.match(run('modalHtml'), /data-apply-movement="true">ذخیره و انتقال/);

            run('TensileState.dispositionDateIso = "2026-11-01"');
            element('disposition-next-stage').value = 'APPROVED';
            element('disposition-inspection').value = 'ACCEPTED';
            const submit = element('form-tensile-disposition').listeners.submit;
            await submit({preventDefault() {}});
            assert.equal(run('savedDecision.data.applyStageMove'), false);
            await submit({preventDefault() {}, submitter: {dataset: {applyMovement: 'true'}}});
            assert.equal(run('savedDecision.data.applyStageMove'), true);
            assert.equal(run('savedDecision.id'), row.id);
        }
    }
});

test('archived tensile pieces show a disabled movement action', async () => {
    const row = {id: 'test', testIndex: 1};
    const piece = {id: 'p', currentStage: 'TENSILE', archivedAt: '2026-11-01'};
    const {run, element} = await dispositionFixture(piece, row);
    assert.match(run('modalHtml'), /data-apply-movement="false">ذخیره اصلاحات/);
    assert.match(run('modalHtml'), /data-apply-movement="true" disabled>ذخیره و انتقال/);

    const submit = element('form-tensile-disposition').listeners.submit;
    await submit({preventDefault() {}, submitter: {dataset: {applyMovement: 'true'}}});
    assert.equal(run('typeof savedDecision'), 'undefined');
});

test('editing a pending tensile test reports the automatic transfer', async () => {
    const {run, element} = browser();
    for (const index of [1, 2]) {
        element(`tensile-${index}-uts`).value = '350';
    }
    run(`globalThis.parseOptionalNumber = value => value === "" ? null : Number(value);
        globalThis.showToast = message => { globalThis.lastToast = message; };
        globalThis.PieceAPI = {getById: async () => ({currentStage: "SHOT_BLASTING"})};
        globalThis.refreshTensilePanel = async piece => { globalThis.refreshedStage = piece.currentStage; };
        globalThis.TensileTestAPI = {update: async () => ({disposition: {systemGenerated: true}})};
        TensileState.editingTestId = "test";
        TensileState.visibleTests = [{id: "test", status: "PENDING_REVIEW"}];`);

    await run('submitNewTensileTest({id: "piece"})');
    assert.match(run('lastToast'), /ویرایش.*شات‌بلاست/);
    assert.equal(run('refreshedStage'), 'SHOT_BLASTING');

    run('TensileState.editingTestId = "test"; TensileState.visibleTests[0].status = "APPROVED";');
    await run('submitNewTensileTest({id: "piece"})');
    assert.equal(run('lastToast'), 'تست کشش ویرایش شد');
});

test('a test-entry operator can delete a reviewed tensile test after confirming', async () => {
    const {run} = browser();
    run(`globalThis.formatDateTime = () => "";
        globalThis.renderTensileSamplesTable = () => "";
        globalThis.renderTensileDispositionSummary = () => "";
        globalThis.reviewedTest = {
            id: "reviewed", testIndex: 1, status: "REJECTED",
            disposition: {systemGenerated: false}, canDelete: true
        };
        AuthState.user = {role: "OPERATOR", permissions: ["REVIEW_TENSILE_TEST"]};`);
    assert.doesNotMatch(run('renderTensileTestCard(reviewedTest)'), /btn-tensile-delete/);
    run('AuthState.user.permissions = ["MANAGE_PIECE_ASSIGNMENT"];');
    assert.match(run('renderTensileTestCard(reviewedTest)'), /btn-tensile-delete/);

    run(`globalThis.deleteButton = {
            dataset: {id: "reviewed"},
            addEventListener(type, handler) { this[type] = handler; }
        };
        document.querySelectorAll = selector => selector === ".btn-tensile-delete" ? [deleteButton] : [];
        globalThis.confirm = message => { globalThis.confirmation = message; return true; };
        globalThis.TensileTestAPI = {delete: async id => { globalThis.deletedTest = id; }};
        globalThis.refreshTensilePanel = async () => {};
        globalThis.showToast = () => {};
        TensileState.visibleTests = [reviewedTest];
        TensileState.editingTestId = reviewedTest.id;
        attachTensilePanelEvents({id: "piece"});`);
    await run('deleteButton.click()');
    assert.match(run('confirmation'), /تست کشش و تعیین‌تکلیف آن/);
    assert.equal(run('deletedTest'), 'reviewed');
    assert.equal(run('TensileState.editingTestId'), null);
});
