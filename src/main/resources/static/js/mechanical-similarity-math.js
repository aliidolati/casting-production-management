/* Pure deterministic similarity functions; no server or DOM dependency. */
const MechanicalSimilarityMath = (() => {
    const keys = hb => hb ? ["uts","ys","el","hb"] : ["uts","ys","el"];
    const distance = (a,b) => Math.sqrt(a.reduce((s,v,i)=>s+(v-b[i])**2,0));
    function cluster(rows, requested, hb=false) {
        const metrics=keys(hb);
        if (!rows.length) return [];
        const values=rows.map(r=>metrics.map(k=>r[k]));
        const mean=metrics.map((_,j)=>values.reduce((s,v)=>s+v[j],0)/values.length);
        const scale=mean.map((m,j)=>Math.sqrt(values.reduce((s,v)=>s+(v[j]-m)**2,0)/values.length)||1);
        const points=values.map(v=>v.map((n,j)=>(n-mean[j])/scale[j]));
        const distinct=new Set(points.map(p=>JSON.stringify(p))).size;
        const k=Math.max(1,Math.min(requested,distinct,rows.length));
        // Deterministic farthest-first seeding, followed by Lloyd iterations.
        let centers=[points.reduce((best,p)=>distance(p,mean.map(()=>0))<distance(best,mean.map(()=>0))?p:best)];
        while(centers.length<k) {
            centers.push(points.reduce((best,p)=>Math.min(...centers.map(c=>distance(p,c)))>Math.min(...centers.map(c=>distance(best,c)))?p:best));
        }
        let labels=[];
        for(let i=0;i<100;i++){
            const next=points.map(p=>centers.reduce((best,c,j)=>distance(p,c)<distance(p,centers[best])?j:best,0));
            if(next.every((v,j)=>v===labels[j])) break;
            labels=next;
            centers=centers.map((c,j)=>{
                const members=points.filter((_,idx)=>labels[idx]===j);
                return members.length?c.map((_,d)=>members.reduce((s,v)=>s+v[d],0)/members.length):c;
            });
        }
        return centers.map((_,i)=>rows.filter((r,j)=>labels[j]===i)).filter(g=>g.length)
            .sort((a,b)=>a.reduce((s,r)=>s+r.ys,0)/a.length-b.reduce((s,r)=>s+r.ys,0)/b.length);
    }
    function similar(rows,target,tolerances,hb=false,excludedId=null) {
        const metrics=keys(hb);
        if(metrics.some(k=>!Number.isFinite(target[k])||!Number.isFinite(tolerances[k])||tolerances[k]<=0)) return [];
        return rows.filter(r=>r.pieceId!==excludedId&&metrics.every(k=>Number.isFinite(r[k])&&Math.abs(r[k]-target[k])<=tolerances[k]+1e-9))
            .map(r=>({...r,distance:Math.sqrt(metrics.reduce((s,k)=>s+((r[k]-target[k])/tolerances[k])**2,0)/metrics.length)}))
            .sort((a,b)=>a.distance-b.distance||String(a.pieceId).localeCompare(String(b.pieceId)));
    }
    function common(group, population, field) {
        const values=r=>field==="project"?[r.project]:field==="part"?[r.project+" / "+(r.definitionRow??"—")+" / "+r.part]:
            [...new Set((r[field]||[]).map(b=>b.code))];
        const count=rows=>{const counts=new Map();let known=0;for(const r of rows){const a=values(r).filter(Boolean);if(a.length)known++;for(const v of a)counts.set(v,(counts.get(v)||0)+1);}return {counts,known};};
        const g=count(group), p=count(population);
        return [...g.counts].map(([value,n])=>({value,n,known:g.known,base:p.counts.get(value)||0,baseKnown:p.known,
            share:n/group.length,baseShare:(p.counts.get(value)||0)/population.length}))
            .sort((a,b)=>b.n-a.n||a.value.localeCompare(b.value));
    }
    return {cluster,similar,common,keys};
})();
if(typeof module!=="undefined"&&module.exports) module.exports=MechanicalSimilarityMath;
