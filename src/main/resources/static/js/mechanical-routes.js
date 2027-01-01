// Read-only calculations shared by the mechanical reports. Each batch row represents one selected test.
const MechanicalRoutes = (() => {
    const phases = {FIRST:"مرحله اول", SECOND:"مرحله دوم عادی", AGING:"پیرسازی"};
    const fields = {project:"پروژه",part:"نام قطعه",melt:"ذوب",...phases,status:"وضعیت آزمون"};
    const statuses = {APPROVED:"تأییدشده", REJECTED:"مردود", PENDING_REVIEW:"در انتظار", RETEST_REQUIRED:"نیازمند تکرار"};
    const batch = (row,key) => key==="melt" ? row.melt : row.heatByKind?.[key]?.batch;
    const value = (row,key) => key in phases || key==="melt" ? batch(row,key)?.code : row[key];
    const known = Number.isFinite;
    const mean = items => {
        const valid=items.filter(known);
        return valid.length ? valid.reduce((a,b)=>a+b,0)/valid.length : null;
    };
    const fmt = new Intl.NumberFormat("fa-IR",{maximumFractionDigits:3});
    const n = v => known(v) ? fmt.format(v) : "—";
    const pct = (a,b) => b ? n(100*a/b)+"٪" : "—";
    function fits(row,selections,stage,bounds) {
        if(Object.entries(selections).some(([key,set])=>set.size && !set.has(value(row,key))))return false;
        if(bounds.every(x=>x==null))return true;
        const candidates=stage ? [batch(row,stage)] : Object.keys(phases).map(k=>batch(row,k));
        return candidates.some(b=>b && bounds.every((x,i)=>{
            if(x==null)return true;
            const v=i<2?b.temperature:b.hours;
            return known(v) && (i%2 ? v<=x : v>=x);
        }));
    }
    // Compare with the disjoint remainder for the same factor. Unknown links and pending tests stay out.
    function risk(rows,minimum) {
        const results=[];
        for(const [key,title] of Object.entries({melt:"ذوب",...phases,primary:"شمش اولیه",recycled:"شمش برگشتی"})){
            const groups=new Map();
            let total=0,rejected=0;
            for(const row of rows){
                if(!["REJECTED","APPROVED"].includes(row.status))continue;
                const code=key==="primary"?row.melt?.primaryBatch:key==="recycled"?row.melt?.recycledBatch:value(row,key);
                if(!code)continue;
                if(!groups.has(code))groups.set(code,{key,title,code,rows:[],failed:0});
                const g=groups.get(code);g.rows.push(row);total++;
                if(row.status==="REJECTED"){g.failed++;rejected++;}
            }
            for(const g of groups.values()){
                const count=g.rows.length,other=total-count;
                if(count<minimum || other<minimum || !other)continue;
                const rest=rejected-g.failed;
                results.push({...g,count,other,rest,gap:100*(g.failed/count-rest/other)});
            }
        }
        return results.sort((a,b)=>b.gap-a.gap || b.count-a.count);
    }
    function match(ref,row,criteria,tolerance) {
        if(!ref || !row || ref.pieceId===row.pieceId || !criteria.length)return false;
        return criteria.every(key=>{
            if(key==="chemistry"){
                const elements=["al","si","mg","cu","fe","mn","zn","ti"];
                return elements.every(e=>known(ref.chemistry?.[e]) && known(row.chemistry?.[e])
                    && Math.abs(ref.chemistry[e]-row.chemistry[e])<=tolerance.chemistry+1e-9);
            }
            if(key==="cycle"){
                const x=batch(ref,tolerance.phase),y=batch(row,tolerance.phase);
                return ["temperature","hours"].every(k=>known(x?.[k]) && known(y?.[k])
                    && Math.abs(x[k]-y[k])<=tolerance[k]+1e-9);
            }
            const id=batch(ref,key)?.id;
            return !!id && id===batch(row,key)?.id;
        });
    }
    function outcomes(rows,key) {
        const groups=new Map(), metrics=["YS","UTS","EL","Q"];
        for(const row of rows){
            const label=row[key]??null;
            if(!groups.has(label))groups.set(label,[]);
            groups.get(label).push(row);
        }
        return [...groups].sort(([a],[b])=>a==null?1:b==null?-1:String(a).localeCompare(String(b),"fa",{numeric:true}))
            .map(([label,items])=>{
                const decided=items.filter(r=>["APPROVED","REJECTED"].includes(r.status));
                return {label,count:items.length,decided:decided.length,approved:decided.filter(r=>r.status==="APPROVED").length,
                    metrics:Object.fromEntries(metrics.map(k=>{
                        const paired=items.map(r=>r.measures[k]).filter(m=>known(m?.before)&&known(m?.after)&&known(m?.delta));
                        return [k,{n:paired.length,...Object.fromEntries(["before","after","delta"].map(f=>[f,mean(paired.map(m=>m[f]))]))}];
                    }))};
            });
    }
    function excel(name,sheets) {
        // SpreadsheetML stores untrusted labels strictly as strings, never as formulas.
        const xml=v=>String(v??"").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
        const chunks=['<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">'];
        for(const [title,rows] of Object.entries(sheets)){
            chunks.push('<Worksheet ss:Name="'+xml(title)+'"><Table>');
            for(const row of rows)chunks.push("<Row>"+row.map(v=>'<Cell><Data ss:Type="'+(known(v)?"Number":"String")+'">'+xml(v)+'</Data></Cell>').join("")+"</Row>");
            chunks.push('</Table><WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><DisplayRightToLeft/></WorksheetOptions></Worksheet>');
        }
        chunks.push("</Workbook>");
        const url=URL.createObjectURL(new Blob(chunks,{type:"application/vnd.ms-excel;charset=utf-8"}));
        const a=document.createElement("a");a.href=url;a.download=name+".xml";a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
    }
    function cycleButton(b) {
        const btn=document.createElement("button");
        btn.type="button";btn.className="route-code";btn.textContent=b.code;
        btn.onclick=()=>{
            const dlg=document.createElement("dialog");dlg.className="route-dialog";dlg.dir="rtl";
            const title=document.createElement("h3");title.textContent="محموله کوره · "+b.code;dlg.append(title);
            const date=b.date?new Intl.DateTimeFormat("fa-IR",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(b.date)):"—";
            for(const [label,val] of [["مرحله",b.stage||phases[b.kind]||"تعیین‌نشده"],["تاریخ عملیات",date],["اندازه کوره",b.furnaceSize],["دما (°C)",n(b.temperature)],["مدت (ساعت)",n(b.hours)]]){
                const p=document.createElement("p");p.textContent=label+" · "+(val??"—");dlg.append(p);
            }
            const back=document.createElement("button");back.className="btn btn-secondary";back.textContent="بستن";back.onclick=()=>dlg.close();
            dlg.append(back);dlg.onclose=()=>dlg.remove();document.body.append(dlg);dlg.showModal();
        };
        return btn;
    }
    return {phases,fields,statuses,batch,value,n,pct,fits,risk,match,outcomes,excel,cycleButton};
})();
if(typeof module!=="undefined" && module.exports)module.exports=MechanicalRoutes;
