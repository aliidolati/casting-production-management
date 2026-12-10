const test=require("node:test");
const assert=require("node:assert/strict");
const math=require("../../main/resources/static/js/mechanical-similarity-math.js");
const row=(pieceId,uts,ys,el,melt=[])=>({pieceId,uts,ys,el,project:"TEST",part:"P",melt,heat:[]});
test("deterministic clustering separates two groups, retains every piece and handles constants",()=>{
    const rows=[row("a",300,220,4),row("b",302,221,4.1),row("c",340,270,8),row("d",342,271,8.1)];
    const ids=g=>g.map(a=>a.map(x=>x.pieceId));
    assert.deepEqual(ids(math.cluster(rows,2)),[["a","b"],["c","d"]]);
    assert.deepEqual(ids(math.cluster(rows,2)),ids(math.cluster(rows,2)));
    assert.equal(math.cluster([row("a",300,220,4),row("b",300,220,4)],8).length,1);
    assert.deepEqual(math.cluster([],4),[]);
});
test("tolerances are per metric, reference is excluded, and ranking is deterministic",()=>{
    const rows=[row("a",320,265,6.5),row("b",321,266,6.5),row("c",324,270,6.9),row("d",320,265,7.1)];
    const matches=math.similar(rows,rows[0],{uts:10,ys:10,el:.5},false,"a");
    assert.deepEqual(matches.map(x=>x.pieceId),["b","c"]);
    assert.ok(matches[0].distance<matches[1].distance);
    assert.deepEqual(math.similar(rows,rows[0],{uts:0,ys:10,el:.5}),[]);
});
test("common batches count distinct pieces, expose unknown coverage and population prevalence",()=>{
    const a=row("a",320,265,6.5,[{code:"M1"},{code:"M1"},{code:"M2"}]);
    const b=row("b",321,266,6.5,[{code:"M1"}]);const c=row("c",324,270,6.9);
    const result=math.common([a,b],[a,b,c],"melt");
    assert.deepEqual(result[0],{value:"M1",n:2,known:2,base:2,baseKnown:2,share:1,baseShare:2/3});
    assert.equal(result[1].n,1);
});
test("HB participates only when explicitly selected",()=>{
    const a={...row("a",320,265,6.5),hb:80};
    const b={...row("b",320,265,6.5),hb:100};
    const tol={uts:10,ys:10,el:.5,hb:5};
    assert.equal(math.similar([b],a,tol,false).length,1);
    assert.equal(math.similar([b],a,tol,true).length,0);
});
