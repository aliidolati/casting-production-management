const MechanicalSimilarity = (() => {
    const by=id=>document.getElementById("ms-"+id);
    const colors=["#2563eb","#d97706","#0d9488","#9333ea","#dc2626","#64748b","#0891b2","#a16207"];
    const fmt=new Intl.NumberFormat("fa-IR",{maximumFractionDigits:2});
    const n=v=>v==null?"—":fmt.format(v);
    const date=v=>v?new Intl.DateTimeFormat("fa-IR",{dateStyle:"short",timeZone:"UTC"}).format(new Date(v.slice(0,10)+"T00:00:00Z")):"—";
    const esc=v=>escapeHtml(String(v??"—"));
    let rows=[],groups=[],selected=0,mode="groups",matches=[],request=0, page=0, includedHb=false, targetId=null;
    const size=50;
    let sourceParams=null, routeRequest=0;
    const changes=["uts","ys","el","hb"];
    async function routeSearch(){
        const ref=rows.find(r=>r.pieceId===targetId);
        const keys=[...by("route").querySelectorAll("input[type=checkbox]:checked")].map(el=>el.value);
        const message=by("search-status");
        if(!ref || !keys.length){message.textContent="قطعه مرجع و حداقل یک شرط را انتخاب کنید.";return;}
        const tolerance={phase:by("phase").value};
        for(const id of ["temperature","hours","chemistry"]){
            tolerance[id]=by(id).valueAsNumber;
            if(keys.includes(id==="chemistry"?"chemistry":"cycle") && (!Number.isFinite(tolerance[id])||tolerance[id]<0)){
                message.textContent="تلرانس باید صفر یا عددی مثبت باشد.";return;
            }
        }
        const token=++routeRequest;
        message.textContent="در حال مقایسه شرایط تولید…";
        try{
            const result=await BatchQualityAPI.report(sourceParams);
            if(token!==routeRequest || !hasPermission("VIEW_DASHBOARD"))return;
            const linked=new Map(result.rows.map(r=>[r.testId,r]));
            const anchor=linked.get(ref.testId);
            if(!anchor)throw Error("آزمون مرجع تغییر کرده است. تحلیل را به‌روز کنید.");
            if(keys.includes("chemistry") && !result.chemistryAllowed)throw Error("دسترسی کوانتومتری لازم است.");
            const missing=keys.some(k=>k==="chemistry"?["al","si","mg","cu","fe","mn","zn","ti"].some(e=>!Number.isFinite(anchor.chemistry?.[e])):
                k==="cycle"?["temperature","hours"].some(e=>!Number.isFinite(MechanicalRoutes.batch(anchor,tolerance.phase)?.[e])):
                !MechanicalRoutes.batch(anchor,k));
            if(missing)throw Error("سابقه قطعه مرجع برای شرط‌های انتخابی ناقص یا مبهم است.");
            matches=rows.filter(r=>MechanicalRoutes.match(anchor,linked.get(r.testId),keys,tolerance))
                .map(r=>({...r,delta:changes.map(k=>Number.isFinite(r[k])&&Number.isFinite(ref[k])?r[k]-ref[k]:null)}));
            mode="route";page=0;
            message.textContent=n(matches.length)+" قطعه با شرایط مشترک · اختلاف نسبت به قطعه "+ref.number+" · تست "+ref.testIndex;
            render();
        }catch(e){if(token===routeRequest)message.textContent=e.message;}
    }
    function open(){
        if(!hasPermission("VIEW_DASHBOARD"))return;
        showSection("mechanical-similarity-section");setActiveNavButton("dashboard");load();
    }
    function close(){
        routeRequest++;sourceParams=null;request++;rows=[];groups=[];matches=[];targetId=null;page=0;selected=0;mode="groups";
        for(const id of ["summary","groups","common","table","targets","chart","pager"]) if(by(id))by(id).replaceChildren();
        if(by("status"))by("status").textContent="";
        if(by("target"))by("target").replaceChildren(new Option("ورود دستی مقادیر",""));
        if(by("search-status"))by("search-status").textContent="";
        if(by("chart-note"))by("chart-note").textContent="";
        for(const k of ["uts","ys","el","hb"])if(by("value-"+k))by("value-"+k).value="";
    }
    async function load(){
        routeRequest++;
        by("elements").hidden=!hasPermission("VIEW_SPECTROMETRY");
        if(by("elements").hidden)by("elements").querySelector("input").checked=false;
        const token=++request;
        rows=[];groups=[];matches=[];targetId=null;page=0;
        by("target").replaceChildren(new Option("ورود دستی مقادیر",""));by("search-status").textContent="";by("chart-note").textContent="";
        for(const id of ["summary","groups","common","table","targets","chart","pager"])by(id).replaceChildren();
        by("status").textContent="در حال خواندن نتایج آزمون‌ها…";
        try{
            const toIso=id=>{
                const raw=by(id).value.trim();
                if(!raw)return "";
                const day=parseJalaliDateInput(raw);
                if(!day)throw new Error("تاریخ را به شکل سال/ماه/روز وارد کنید.");
                return jalaliToGregorian(day.jy,day.jm,day.jd).map((part,i)=>String(part).padStart(i?2:4,"0")).join("-");
            };
            const params={basis:by("basis").value,project:by("project").value.trim(),part:by("part").value.trim(),
                from:toIso("from"),to:toIso("to"),archived:by("archived").checked,hb:by("hb").checked};
            const data=await MechanicalSimilarityAPI.report(params);
            if(token!==request||!hasPermission("VIEW_DASHBOARD"))return;
            sourceParams=params;includedHb=params.hb;rows=data.rows.map(r=>({...r,
                FIRST:r.heat.filter(b=>b.kind==="FIRST"),SECOND:r.heat.filter(b=>b.kind==="SECOND"),
                AGING:r.heat.filter(b=>b.kind==="AGING"),pending:r.heat.filter(b=>!b.kind)
            }));by("status").textContent="تست‌های انتخاب‌شده: "+n(data.eligibleTests)+" · فاقد نمونه کامل: "+n(data.excludedTests);
            by("summary").textContent=n(rows.length)+" قطعه دارای داده معتبر";
            by("target").replaceChildren(new Option("ورود دستی مقادیر",""));
            for(const r of rows)by("target").append(new Option(r.project+" / "+r.definitionRow+" / "+r.part+" / "+r.number+" · تست "+r.testIndex,r.pieceId));
            by("targets").textContent=includedHb?"سختی HB در محاسبه لحاظ می‌شود.":"سختی HB در محاسبه لحاظ نمی‌شود.";
            by("hb-fields").hidden=!includedHb;
            recluster();
        }catch(e){if(token===request)by("status").textContent="خطا در دریافت داده‌ها: "+(e.message||"لطفاً فیلترها را بررسی کنید.");}
    }
    function recluster(){
        routeRequest++;
        groups=MechanicalSimilarityMath.cluster(rows,Number(by("k").value),includedHb);
        mode="groups";selected=0;page=0;render();
    }
    function search(){
        routeRequest++;
        const keys=MechanicalSimilarityMath.keys(includedHb);
        let target={},tolerance={};
        for(const k of keys){
            const raw=by("value-"+k).value, tol=by("tol-"+k).value;
            if(raw.trim()===""||tol.trim()===""||!Number.isFinite(Number(raw))||Number(raw)<0||!Number.isFinite(Number(tol))||Number(tol)<=0){by("search-status").textContent="مقادیر و تلرانس مثبت معتبر وارد کنید.";return;}
            target[k]=Number(raw);tolerance[k]=Number(tol);
        }
        matches=MechanicalSimilarityMath.similar(rows,target,tolerance,includedHb,targetId);
        mode="similar";page=0;by("search-status").textContent=n(matches.length)+" قطعه مشابه";render();
    }
    function chooseTarget(){
        routeRequest++;targetId=by("target").value||null;
        const r=rows.find(x=>x.pieceId===targetId);
        if(r)for(const k of MechanicalSimilarityMath.keys(includedHb))by("value-"+k).value=r[k];
    }
    function active(){return mode!=="groups"?matches:groups[selected]||[];}
    function chart(){
        const svg=by("chart");svg.replaceChildren();
        by("chart-note").textContent="";
        if(!rows.length)return;
        const xKey=by("axis-x").value,yKey=by("axis-y").value;
        const xMin=Math.min(...rows.map(r=>r[xKey])),xMax=Math.max(...rows.map(r=>r[xKey]));
        const yMin=Math.min(...rows.map(r=>r[yKey])),yMax=Math.max(...rows.map(r=>r[yKey]));
        const xpos=v=>64+(xMax===xMin ? 0.5 :(v-xMin)/(xMax-xMin))*670;
        const ypos=v=>270-(yMax===yMin ? 0.5 :(v-yMin)/(yMax-yMin))*230;
        function el(tag,attrs,content){const e=document.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(content!=null)e.textContent=content;return e;}
        for(let i=0;i<=4;i++){
            const x=64+i*167.5,y=270-i*57.5;
            svg.append(el("line",{x1:x,x2:x,y1:40,y2:270,stroke:"currentColor",opacity:".12"}),el("line",{x1:64,x2:734,y1:y,y2:y,stroke:"currentColor",opacity:".12"}),
                el("text",{x,y:290,"text-anchor":"middle",fill:"currentColor","font-size":12},n(xMin+(xMax-xMin)*i/4)),
                el("text",{x:57,y:y+4,"text-anchor":"end",fill:"currentColor","font-size":12},n(yMin+(yMax-yMin)*i/4)));
        }
        svg.append(el("text",{x:400,y:310,"text-anchor":"middle",fill:"currentColor"},xKey.toUpperCase()),el("text",{x:65,y:22,fill:"currentColor"},yKey.toUpperCase()));
        const activeIds=new Set(active().map(r=>r.pieceId));
        const stride=Math.max(1,Math.ceil(rows.length/2000));
        let pointIndex=0, shown=0;
        groups.forEach((g,i)=>g.forEach(r=>{
            if(pointIndex++%stride!==0)return;
            shown++;
            const point=el("circle",{cx:xpos(r[xKey]),cy:ypos(r[yKey]),r:activeIds.has(r.pieceId)?4:2.6,fill:colors[i%colors.length],opacity:activeIds.has(r.pieceId)?".9":".23"});
            point.append(el("title",{},r.project+" / "+r.definitionRow+" / "+r.part+" / "+r.number+" | UTS "+n(r.uts)+" | YS "+n(r.ys)+" | EL "+n(r.el)));
            point.addEventListener("click",()=>openPieceProfile(r.pieceId));svg.append(point);
        }));
        by("chart-note").textContent=shown<rows.length?"نمایش "+n(shown)+" نقطه از "+n(rows.length)+"؛ جدول و تحلیل شامل همه قطعات است.":"";
    }
    function render(){
        const container=by("groups");container.replaceChildren();
        groups.forEach((g,i)=>{
            const button=document.createElement("button");button.type="button";button.className="ms-group";
            button.style.setProperty("--ms-group-color",colors[i%colors.length]);
            button.setAttribute("aria-pressed",String(mode==="groups"&&selected===i));
            const avg=k=>g.reduce((s,r)=>s+r[k],0)/g.length;
            button.innerHTML="<strong>گروه "+n(i+1)+" · "+n(g.length)+" قطعه</strong><span>UTS "+n(avg("uts"))+" · YS "+n(avg("ys"))+" · EL "+n(avg("el"))+(includedHb?" · HB "+n(avg("hb")):"")+"</span>";
            button.onclick=()=>{routeRequest++;mode="groups";selected=i;page=0;render();};container.append(button);
        });
        chart();renderCommon();renderTable();
    }
    function renderCommon(){
        const g=active(),root=by("common");root.replaceChildren();
        if(!g.length)return;
        for(const [field,label] of [["melt","شناسنامه‌های ذوب"],["FIRST","کوره‌های مرحله اول"],["SECOND","کوره‌های مرحله دوم عادی"],["AGING","کوره‌های پیرسازی"],["pending","کوره‌های تعیین‌نشده"],["project","پروژه‌ها"],["part","تعریف قطعه"]]){
            const common=MechanicalSimilarityMath.common(g,rows,field),box=document.createElement("section");box.className="ms-common-card";
            const h=document.createElement("h4");h.textContent=label;box.append(h);
            const coverage=document.createElement("p");coverage.textContent="سوابق موجود: "+n(common[0]?.known||0)+" از "+n(g.length)+" قطعه";box.append(coverage);
            const table=document.createElement("table");table.innerHTML="<thead><tr><th>شناسه</th><th>گروه</th><th>کل جامعه</th></tr></thead>";
            const body=document.createElement("tbody");
            common.slice(0,20).forEach(item=>{const tr=document.createElement("tr");tr.innerHTML="<td>"+esc(item.value)+"</td><td>"+n(item.n)+" · "+n(item.share*100)+"٪</td><td>"+n(item.base)+" · "+n(item.baseShare*100)+"٪</td>";body.append(tr);});
            table.append(body);box.append(table);
            if(common.length>20){const p=document.createElement("p");p.textContent="۲۰ مورد پرتکرار از "+n(common.length)+" مورد؛ همه سوابق در جدول قطعات موجود است.";box.append(p);}
            root.append(box);
        }
    }
    const batchText=b=>b?.length?b.map(x=>x.code+" ("+date(x.date)+(x.stage?"، "+x.stage:"")+")").join("، "):"—";
    function renderTable(){
        const g=active(),table=by("table");
        table.innerHTML="<thead><tr><th>پروژه</th><th>نام قطعه</th><th>ردیف تعریف</th><th>شماره</th><th>آزمون</th><th>تعداد نمونه</th><th>UTS</th><th>YS</th><th>EL</th><th>HB</th><th>بچ ذوب</th><th>مرحله اول</th><th>مرحله دوم عادی</th><th>پیرسازی</th><th>تعیین‌نشده</th>"+(mode==="similar"?"<th>فاصله</th>":mode==="route"?"<th>ΔUTS</th><th>ΔYS</th><th>ΔEL</th><th>ΔHB</th>":"")+"<th>پروفایل / مقایسه</th></tr></thead>";
        const body=document.createElement("tbody");
        for(const r of g.slice(page*size,(page+1)*size)){
            const tr=document.createElement("tr");
            const vals=[r.project,r.part,r.definitionRow,r.number,r.testIndex+" · "+date(r.recordedAt),n(r.samples),n(r.uts),n(r.ys),n(r.el),n(r.hb),batchText(r.melt),batchText(r.FIRST),batchText(r.SECOND),batchText(r.AGING),batchText(r.pending)];
            if(mode==="similar")vals.push(n(r.distance));
            if(mode==="route")vals.push(...r.delta.map(n));
            for(const v of vals){const td=document.createElement("td");td.textContent=v;tr.append(td);}
            [r.FIRST,r.SECOND,r.AGING,r.pending].forEach((batches,i)=>{
                if(!batches.length)return;
                tr.cells[11+i].replaceChildren(...batches.flatMap(b=>[MechanicalRoutes.cycleButton(b)," "+date(b.date)+(b.stage?"، "+b.stage:"")+" "]));
            });
            const actions=document.createElement("td");
            const profile=document.createElement("button");profile.type="button";profile.className="btn btn-secondary btn-sm";profile.textContent="پروفایل";profile.onclick=()=>openPieceProfile(r.pieceId);
            const compare=document.createElement("button");compare.type="button";compare.className="btn btn-secondary btn-sm";compare.textContent="مشابه‌ها";compare.onclick=()=>{by("target").value=r.pieceId;chooseTarget();search();};
            actions.append(profile,compare);tr.append(actions);body.append(tr);
        }
        table.append(body);
        const pager=by("pager");pager.replaceChildren();
        const text=document.createElement("span");text.textContent=n(g.length)+" قطعه · صفحه "+n(page+1)+" از "+n(Math.max(1,Math.ceil(g.length/size)));
        for(const [label,d] of [["قبلی",-1],["بعدی",1]]){const button=document.createElement("button");button.type="button";button.className="btn btn-secondary btn-sm";button.textContent=label;button.disabled=page+d<0||(page+d)*size>=g.length;button.onclick=()=>{page+=d;renderTable();};pager.append(button);}
        pager.append(text);
    }
    function csv(excel=false){
        const g=active();if(!g.length)return;
        const quote=v=>{let s=String(v??"");if(/^\s*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
        const header=["project","part","definitionRow","number","testIndex","recordedAt","samples","UTS","YS","EL","HB","melt","first","second","aging","pending","distance","ΔUTS","ΔYS","ΔEL","ΔHB"];
        const data=[header,...g.map(r=>[r.project,r.part,r.definitionRow,r.number,r.testIndex,r.recordedAt,r.samples,r.uts,r.ys,r.el,r.hb,batchText(r.melt),batchText(r.FIRST),batchText(r.SECOND),batchText(r.AGING),batchText(r.pending),r.distance,...(r.delta||[null,null,null,null])])];
        if(excel===true){if(hasPermission("VIEW_DASHBOARD"))MechanicalRoutes.excel("similarity",{"قطعات":data});return;}
        const lines=data.map(r=>r.map(quote).join(",")).join("\r\n");
        const url=URL.createObjectURL(new Blob(["\uFEFF",lines],{type:"text/csv;charset=utf-8"}));
        const a=document.createElement("a");a.href=url;a.download="mechanical-similarity.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    function init(){
        attachPersianDatePicker(by("from"),{editable:true});attachPersianDatePicker(by("to"),{editable:true});
        by("route-search").onclick=routeSearch;
        by("excel").onclick=()=>csv(true);
        by("apply").onclick=load;by("k").onchange=recluster;by("target").onchange=chooseTarget;by("search").onclick=search;
        for(const k of ["uts","ys","el","hb"])by("value-"+k).oninput=()=>{routeRequest++;targetId=null;by("target").value="";};
        by("axis-x").onchange=chart;by("axis-y").onchange=chart;by("csv").onclick=csv;
        by("back").onclick=()=>document.getElementById("nav-btn-dashboard").click();
        document.getElementById("btn-dashboard-mechanical-similarity").addEventListener("click",open);
    }
    document.addEventListener("DOMContentLoaded",init);
    return {open,close,init};
})();
