const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

function fixture() {
    const context = vm.createContext({
        escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;'),
    });
    for (const filename of ['radiography.js', 'radiography-stamps.js', 'radiography-report.js', 'radiography-workflow.js']) {
        vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../../main/resources/static/js', filename), 'utf8'), context);
    }
    return code => vm.runInContext(code, context);
}

test('text points and ranges preserve labels and remain compatible with numeric snapshots', () => {
    const run = fixture();
    assert.equal(run(`formatPositionsText([{startCm:'L4',endCm:'L4'}, {startCm:'L5',endCm:'L7'},
        {startCm:12,endCm:20},{startCm:25,endCm:'25'},{startCm:'01',endCm:'1'}])`), '(L4)(L5-L7)(12-20)(25)(01-1)');
    assert.equal(run(`formatDefectLocation({startCm:'L4',endCm:'L4'})`), 'L4');
    assert.equal(run(`formatDefectLocation({startCm:'L4',endCm:'L7'})`), 'L4-L7');
    assert.equal(run(`formatDefectLocation({startCm:12,endCm:20})`), '12-20 cm');
    assert.equal(run(`formatStructuredDefect({defectType:'CR',startCm:'L4',endCm:'L4'})`), 'CR(L4)');
});

test('reshoot precedes welding in text and preview while other chains retain their order', () => {
    const run = fixture();
    run(`var draft = {defectType:'F.M.M',defectClass:'T1',welded:true,reshootOk:true,positions:[{startCm:'L4',endCm:'L4'}]}`);
    assert.equal(run('formatDefectChainText(draft)'), '(L4) F.M.M T1 → ریشوت → جوش → OK');
    const html = run('renderDefectChainVisual(draft)');
    assert.ok(html.indexOf('ریشوت') < html.indexOf('جوش'));
    assert.ok(html.indexOf('جوش') < html.indexOf('>OK<'));
    assert.equal(run(`formatDefectChainText({...draft,welded:false})`), '(L4) F.M.M T1 → ریشوت → OK');
    assert.equal(run(`formatDefectChainText({...draft,reshootOk:false,secondDefect:{defectType:'CR',correctiveAction:'OK'}})`),
        '(L4) F.M.M T1 → جوش → CR → OK');
});

test('text positions are escaped in report chips and the visual preview', () => {
    const run = fixture();
    run(`var defect = {id:'synthetic', reportLineId:'synthetic-line', defectType:'CR',
        positions:[{startCm:'L<test>',endCm:'L<test>'}]}`);
    for (const html of [run('renderDefectChainVisual(defect)'), run('renderReportDefectChip(defect,false)')]) {
        assert.ok(html.includes('L&lt;test&gt;'));
        assert.ok(!html.includes('L<test>'));
    }
});

test('free-text defects retain line breaks and render literal text without a category or welding marker', () => {
    const run = fixture();
    const text = '  L4 → بررسی\n<img src=x>  ';
    run(`var textDefect = { id: 'text', entryMode: 'FREE_TEXT', welded:true, defectType: 'F.M.L', freeText: ${JSON.stringify(text)} };`);
    assert.equal(run('formatDefectChainText(textDefect)'), text);
    const html = run('renderReportDefectChip(textDefect, true)');
    assert.ok(html.includes('  L4 → بررسی\n&lt;img src=x&gt;  '));
    assert.doesNotMatch(html, /F\.M\.L|جوش|rt-free-text-weld|rt-defect-chip-weld|<img/);
});

test('course stamps print inside the existing row without live controls', () => {
    const run = fixture();
    run(`var line={id:'a',templateLineId:'x',courseCode:'L1',defects:[]};
        var sealed={...line,courseReview:{state:'APPROVED',code:'AD',name:'<test>'}}`);
    const plain=run('renderRadiographyReportLineRow(line,0,false)');
    const marked=run('renderRadiographyReportLineRow(sealed,0,false)');
    assert.equal(marked.match(/<td/g).length,plain.match(/<td/g).length);
    assert.match(marked,/rt-ink">AD/);
    assert.doesNotMatch(marked,/rt-more|<test>/);
});

test('course recipient only gets approve and return, footer stamping is independent', () => {
    const run=fixture();
    run(`var AuthState={user:{id:"reviewer"}},hasPermission=()=>true,isManager=()=>false;
        var line={id:"a",courseReview:{state:"PENDING",userId:"reviewer"}};
        Object.assign(RadiographyReportState,{piece:{},selectedTemplateId:"t",reports:[{templateId:"t",lines:[line]}],
          workflow:{open:true,interpreter:{id:"owner"},permissions:{canEditReport:false}}});`);
    assert.equal(run("canFillRadiographyReport()"),false);
    assert.equal(run("rtCourseActions(line,false).map(x=>x[0]).join()"),'APPROVE,RETURN');
    assert.match(run("rtFooterButtons(false)"),/MANAGER/);
    assert.doesNotMatch(run("rtFooterButtons(false)"),/INTERPRETER/);
    run('AuthState.user.id="owner"');
    assert.match(run("rtFooterButtons(true)"),/INTERPRETER/);
    assert.equal(run("rtCourseActions(line,true).some(a=>a[0]==='APPROVE')"),false);
});

test('only the signer sees removal actions for a sealed course and each footer', () => {
    const run = fixture();
    run(`var AuthState={user:{id:"owner"}},hasPermission=()=>true;
        var line={id:"a",courseReview:{state:"APPROVED",userId:"recipient"}};
        Object.assign(RadiographyReportState,{piece:{},selectedTemplateId:"t",reports:[{templateId:"t",lines:[line],
          interpreterStamp:{userId:"owner"},qualityStamp:{userId:"reviewer"}}],
          workflow:{open:true,interpreter:{id:"owner"}}});`);
    assert.equal(run("rtCourseActions(line,true).map(x=>x[0]).join()"),'DEFECT');
    assert.match(run("rtFooterButtons(true)"),/حذف مهر من \(مفسر\)/);
    assert.doesNotMatch(run("rtFooterButtons(true)"),/MANAGER/);
    run('AuthState.user.id="recipient"; RadiographyReportState.workflow.open=false');
    assert.equal(run("rtCourseActions(line,false).map(x=>x[0]).join()"),'REMOVE');
    assert.equal(run("rtFooterButtons(false)"),'');
    run('AuthState.user.id="reviewer"');
    assert.match(run("rtFooterButtons(false)"),/حذف مهر من \(کنترل کیفیت\)/);
    run('RadiographyReportState.piece.archivedAt="2026-01-01"');
    assert.equal(run("rtFooterButtons(false)"),'');
});

test('radiography header uses a single ordered piece reference and editable first page only', () => {
    const run = fixture();
    run(`Object.assign(RT_COMPANY, {name:"", logo:""});
        var meta={projectCode:"P245", rowNum:12, pieceNumber:37, editable:true, partName:"not printed"};`);
    const first = run('renderSheetHeader(meta,0)');
    assert.match(first, /class="rt-piece-ref" dir="ltr">P245 12 37</);
    assert.doesNotMatch(first, /نام قطعه|کد پروژه|شماره قطعه|not printed|readonly|disabled|<img/);
    assert.match(first, /class="rt-company">\s*<\/div>/);
    assert.equal(run('renderSheetHeader(meta,1)').match(/readonly/g).length,3);
    assert.equal(run('renderSheetHeader({...meta,editable:false},0)').match(/disabled/g).length,3);
    assert.match(run('renderSheetHeader({...meta, projectCode:"<x>",pieceNumber:null},0)'),/&lt;x&gt; 12 —/);
    run(`Object.assign(RT_COMPANY, {name:"<company>", logo:"img/company-logo.png"})`);
    const branded = run('renderSheetHeader(meta,1)');
    assert.match(branded,/&lt;company&gt;/);
    assert.ok(branded.includes('src="img/company-logo.png"'));
    assert.doesNotMatch(branded, /<company>/);
});

test('live header uses the piece definition row before the first save', () => {
    const run = fixture();
    run(`var hasPermission=()=>false;
        Object.assign(RadiographyReportState,{piece:{projectCode:'P245',rowNum:12,pieceNumber:37},
            reports:[],selectedTemplateId:'template'});`);
    assert.match(run('renderSheetHeader(currentReportMeta(),0)'),/>P245 12 37</);
});

test('new gas pore choices stay distinct and old G.P is only retained on existing records', () => {
    const run = fixture();
    const options = run('defectTypeSelectOptionsHtml()');
    assert.doesNotMatch(options, /value="G\.P"/);
    assert.match(options, /value="G\.P\.R"/);
    assert.match(options, /value="G\.P\.E"/);
    assert.match(run('defectTypeSelectOptionsHtml("G.P")'), /value="G\.P" selected disabled/);
    assert.equal(run('formatDefectChainText({defectType:"G.P"})'), 'G.P');
    assert.equal(run(`formatDefectChainText({defectType:"G.P.R",correctiveAction:"OPPOSITE_HATCH_SHADOW",
        secondDefect:{defectType:"G.P.E",correctiveAction:"OPPOSITE_HATCH_SHADOW"}})`),
        'G.P.R → سایه دریچه رو به رو → G.P.E → سایه دریچه رو به رو');
});
