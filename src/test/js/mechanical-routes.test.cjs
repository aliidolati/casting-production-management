const test=require("node:test");
const assert=require("node:assert/strict");
const R=require("../../main/resources/static/js/mechanical-routes.js");
const route=(pieceId,status="APPROVED",code="B")=>({
    pieceId,status,heatByKind:{FIRST:{batch:{id:"A",code:"A",temperature:520,hours:2}},
        SECOND:{batch:{id:code,code,temperature:175,hours:6}}}
});
test("multi-select combines fields and never joins temperature and hours from different cycles",()=>{
    const r=route(1),filters={SECOND:new Set(["B","C"]),status:new Set(["APPROVED"])};
    assert.ok(R.fits(r,filters,"SECOND",[175,175,6,6]));
    assert.ok(!R.fits(r,filters,"",[500,530,6,7]));
    assert.ok(!R.fits(route(2,"REJECTED"),filters,"",[null,null,null,null]));
    assert.ok(!R.fits(r,filters,"AGING",[0,null,null,null]));
});
test("rejection percentages exclude pending, unknown and own-group rows from comparison",()=>{
    const rows=[route(1,"REJECTED"),route(2),route(3,"APPROVED","C"),route(4,"PENDING_REVIEW"),{status:"REJECTED"}];
    const groups=R.risk(rows,1);
    assert.equal(groups.length,2);
    assert.deepEqual([groups[0].code,groups[0].gap,groups[0].other,groups[0].rest],["B",50,1,0]);
    assert.deepEqual(R.risk(rows,2),[]);
});
test("reference search requires independent stage identities, complete chemistry and the selected cycle",()=>{
    const a=route(1),b=route(2,"REJECTED","C"),tol={phase:"SECOND",temperature:0,hours:0,chemistry:0.1};
    assert.ok(R.match(a,b,["FIRST","cycle"],tol));
    assert.ok(!R.match(a,b,["SECOND"],tol));
    assert.ok(!R.match(a,b,["AGING"],tol));
    assert.ok(!R.match(a,a,["FIRST"],tol));
    assert.ok(!R.match(a,b,["chemistry"],tol));
    a.chemistry={al:92,si:7,mg:.5,cu:0,fe:.1,mn:.2,zn:0,ti:0};
    b.chemistry={...a.chemistry,si:7.1};
    assert.ok(R.match(a,b,["chemistry"],tol));
    b.chemistry.fe=null;
    assert.ok(!R.match(a,b,["chemistry"],tol));
});
test("aging outcomes use per-metric counts, signed changes, and decided post-tests",()=>{
    const m={YS:{before:200,after:190,delta:-10}};
    const [g]=R.outcomes([{round:1,status:"APPROVED",measures:m},{round:1,status:"PENDING_REVIEW",measures:{}}],"round");
    assert.equal(g.count,2);assert.equal(g.decided,1);assert.equal(g.approved,1);
    assert.deepEqual(g.metrics.YS,{n:1,before:200,after:190,delta:-10});
    assert.equal(g.metrics.EL.delta,null);
});
