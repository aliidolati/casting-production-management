const test=require("node:test"),assert=require("node:assert/strict");
const m=require("../../main/resources/static/js/batch-quality-math.js");
const row=(id,ys,status,melt,heat)=>({pieceId:id,ys,status,melt:melt?{id:melt,code:melt}:null,heat:heat?{id:heat,code:heat}:null});
test("sample SD, quartiles and outliers; missing is not zero",()=>{
    const s=m.stats([1,2,3,4,100,null,undefined]);
    assert.equal(s.n,5);assert.equal(s.mean,22);assert.equal(s.q1,2);assert.equal(s.median,3);assert.equal(s.q3,4);assert.equal(s.high,4);assert.deepEqual(s.outliers,[100]);
    assert.equal(m.stats([null]).mean,null);assert.equal(m.stats([5]).sd,null);assert.equal(m.stats([1,3]).sd,Math.sqrt(2));
});
test("groups use stable batch identity and pair only jointly linked rows",()=>{
    const rows=[row("a",240,"APPROVED","M1","H1"),row("b",260,"REJECTED","M1","H1"),row("c",null,"PENDING_REVIEW","M1","H2"),row("d",300,"APPROVED",null,"H1")];
    const g=m.group(rows,"melt")[0];assert.equal(g.count,3);assert.equal(g.props.ys.n,2);assert.equal(g.props.ys.mean,250);assert.equal(g.rate,.5);assert.equal(g.other,1);
    assert.equal(m.group(rows,"heat").find(x=>x.heat.id==="H1").count,3);
    assert.equal(m.group(rows,"pair").reduce((s,x)=>s+x.count,0),3);
    assert.equal(m.group(rows,"pair").find(x=>x.heat.id==="H2").rate,null);
});
test("chemistry is based only on measured pieces",()=>{
    const s=m.chemistry([{chemistry:{mg:.5,si:7}},{chemistry:null},{chemistry:{mg:.6,si:7.2}}]);
    assert.equal(s.n,2);assert.equal(s.props.mg.mean,.55);assert.equal(s.props.fe.n,0);
});
