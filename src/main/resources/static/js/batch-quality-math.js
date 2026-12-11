/* Pure batch-level descriptive statistics. One observation per selected piece/test. */
const BatchQualityMath=(()=>{
    const metrics=["uts","ys","el","hb","q"];
    const quantile=(sorted,p)=>{const k=(sorted.length-1)*p,i=Math.floor(k);return sorted[i]+(sorted[Math.min(i+1,sorted.length-1)]-sorted[i])*(k-i);};
    function stats(values){
        const v=values.filter(Number.isFinite).sort((a,b)=>a-b),n=v.length;
        if(!n)return {n:0,mean:null,sd:null,min:null,q1:null,median:null,q3:null,max:null,low:null,high:null,outliers:[]};
        const mean=v.reduce((s,x)=>s+x,0)/n, q1=quantile(v,.25),q3=quantile(v,.75),iqr=q3-q1;
        const inliers=v.filter(x=>x>=q1-1.5*iqr&&x<=q3+1.5*iqr);
        return {n,mean,sd:n>1?Math.sqrt(v.reduce((s,x)=>s+(x-mean)**2,0)/(n-1)):null,min:v[0],q1,median:quantile(v,.5),q3,max:v[n-1],
            low:inliers[0]??v[0],high:inliers.at(-1)??v.at(-1),outliers:v.filter(x=>x<q1-1.5*iqr||x>q3+1.5*iqr)};
    }
    function summarize(rows){
        const props=Object.fromEntries(metrics.map(k=>[k,stats(rows.map(r=>r[k]))]));
        const approved=rows.filter(r=>r.status==="APPROVED").length,rejected=rows.filter(r=>r.status==="REJECTED").length;
        const other=rows.length-approved-rejected;
        return {count:rows.length,approved,rejected,other,rate:approved+rejected?approved/(approved+rejected):null,props};
    }
    function group(rows,mode){
        const groups=new Map();
        for(const r of rows){
            if(mode==="melt"&&!r.melt||mode==="heat"&&!r.heat||mode==="pair"&&(!r.melt||!r.heat))continue;
            const key=mode==="pair"?r.melt.id+"|"+r.heat.id:r[mode].id;
            if(!groups.has(key))groups.set(key,{key,melt:mode==="heat"?null:r.melt,heat:mode==="melt"?null:r.heat,rows:[]});
            groups.get(key).rows.push(r);
        }
        return [...groups.values()].map(g=>({...g,...summarize(g.rows)}));
    }
    function chemistry(rows){
        const measured=rows.filter(r=>r.chemistry);
        return {n:measured.length,props:Object.fromEntries(["al","si","mg","cu","fe","mn","zn","ti"].map(k=>[k,stats(measured.map(r=>r.chemistry[k]))]))};
    }
    return {metrics,stats,summarize,group,chemistry};
})();
if(typeof module!=="undefined"&&module.exports)module.exports=BatchQualityMath;
