const BatchQuality=(()=>{
    const by=id=>document.getElementById("bq-"+id),fmt=new Intl.NumberFormat("fa-IR",{maximumFractionDigits:3}),n=v=>v==null?"—":fmt.format(v);
    const percent=v=>v==null?"—":n(v*100)+"٪";
    const day=v=>v?new Intl.DateTimeFormat("fa-IR",{dateStyle:"short",timeZone:"UTC"}).format(new Date(v.slice(0,10)+"T00:00:00Z")):"—";
    const esc=v=>escapeHtml(String(v??"—"));
    const states={APPROVED:"تأییدشده",REJECTED:"مردود",PENDING_REVIEW:"در انتظار",RETEST_REQUIRED:"نیازمند تکرار"};
    const links={MISSING:"سابقه قابل انتساب موجود نیست",AMBIGUOUS:"انتساب مبهم",LINKED:"مرتبط"};
    let rows=[],population=[],groups=[],selected=null,mode="melt",metric="ys",request=0,tablePage=0,groupPage=0,meltPage=0,heatPage=0,basis="FIRST",chemistryAllowed=false;
    let busy=false,tab="melt";
    const phaseLabels={FIRST:"مرحله اول",SECOND:"مرحله دوم عادی",AGING:"پیرسازی"};
    const link=(r,kind)=>r.heatByKind?.[kind]||{state:"MISSING"};
    const codes=r=>Object.keys(phaseLabels).map(k=>link(r,k).batch?.code||links[link(r,k).state]);
    function selectPhase(row,phase) {
        const heat=link(row,phase);
        return {...row,heat:heat.batch,heatLink:heat.state};
    }
    function projectRow(r) {
        if(tab==="sequence"){
            const first=link(r,"FIRST"),second=link(r,"SECOND");
            const reversed=first.batch && second.batch && first.batch.date>second.batch.date;
            return {...r,sourceMelt:r.melt,sourceMeltLink:r.meltLink,
                melt:reversed?null:first.batch,meltLink:reversed?"AMBIGUOUS":first.state,
                heat:second.batch,heatLink:second.state};
        }
        if(phaseLabels[tab])return selectPhase(r,tab);
        if(tab==="pair" && phaseLabels[by("stage").value])return selectPhase(r,by("stage").value);
        return r;
    }
    function stageOptions(){
        const stage=by("stage"),previous=stage.value;
        stage.parentElement.hidden=!!phaseLabels[tab]||tab==="sequence";
        stage.replaceChildren(new Option("همه مراحل (آخرین کوره)",""));
        if(tab==="pair"){
            for(const [key,name] of Object.entries(phaseLabels))stage.append(new Option(name,key));
        }else{
            for(const name of [...new Set(rows.map(r=>r.heat?.stage).filter(Boolean))].sort())stage.append(new Option(name,name));
        }
        if([...stage.options].some(o=>o.value===previous))stage.value=previous;
    }
    const pageSize=50,chartSize=12,matrixSize=8;
    const label=g=>[g.melt?.code,g.heat?.code].filter(Boolean).join(" / ");
    const unit=k=>k==="uts"||k==="ys"?"MPa":k==="el"?"%":k==="hb"?"HB":"Q";
    function clear(){
        rows=[];population=[];groups=[];selected=null;tablePage=groupPage=meltPage=heatPage=0;chemistryAllowed=false;busy=false;
        for(const id of ["overview","mean","box","matrix","group-table","detail","pieces","pager","group-pager","matrix-pager","coverage"])by(id)?.replaceChildren();
        by("status").textContent="";by("chart-note").textContent="";by("matrix-legend").textContent="";by("csv").disabled=true;
    }
    function close(){request++;clear();by("project").value="";by("part").value="";by("stage").replaceChildren(new Option("همه مراحل",""));}
    function open(){
        if(!hasPermission("VIEW_DASHBOARD"))return;
        showSection("batch-quality-section");setActiveNavButton("dashboard");load();
    }
    function iso(id){
        const raw=by(id).value.trim();if(!raw)return "";
        const p=parseJalaliDateInput(raw);if(!p)throw Error("تاریخ را به شکل سال/ماه/روز وارد کنید.");
        return jalaliToGregorian(p.jy,p.jm,p.jd).map((v,i)=>String(v).padStart(i?2:4,"0")).join("-");
    }
    async function load(){
        const token=++request;clear();busy=true;by("status").textContent="در حال دریافت داده‌ها…";
        try{
            basis=by("basis").value;
            const data=await BatchQualityAPI.report({basis,project:by("project").value.trim(),part:by("part").value.trim(),from:iso("from"),to:iso("to"),archived:by("archived").checked});
            if(token!==request||!hasPermission("VIEW_DASHBOARD"))return;
            rows=data.rows||[];chemistryAllowed=data.chemistryAllowed;busy=false;
            stageOptions();
            by("status").textContent=n(rows.length)+" قطعه دارای آزمون منتخب";rebuild();
        }catch(e){if(token===request){busy=false;by("status").textContent=e.message||"خطا در دریافت گزارش";}}
    }
    function sorted(){
        const sort=by("sort").value;
        return [...groups].sort((a,b)=>{
            if(sort==="count")return b.count-a.count||label(a).localeCompare(label(b));
            const x=a.props[metric][sort],y=b.props[metric][sort];
            return x==null?(y==null?label(a).localeCompare(label(b)):1):y==null?-1:y-x||label(a).localeCompare(label(b));
        });
    }
    function rebuild(){
        if(busy)return;
        metric=by("metric").value;const min=Number(by("min").value);
        mode=tab==="sequence"?"pair":phaseLabels[tab]?"heat":tab;
        population=rows.map(projectRow);
        if((tab==="heat"||tab==="melt") && by("stage").value)population=population.filter(r=>r.heat?.stage===by("stage").value);
        groups=BatchQualityMath.group(population,mode).filter(g=>g.props[metric].n>=min);
        selected=sorted()[0]?.key||null;groupPage=tablePage=meltPage=heatPage=0;
        render();
    }
    function select(key){selected=key;tablePage=0;render();}
    function cards(root,items){
        root.replaceChildren();
        for(const [name,value,hint] of items){
            const d=document.createElement("div");d.className="bq-kpi";
            d.innerHTML="<span>"+esc(name)+"</span><strong>"+esc(value)+"</strong>"+(hint?"<small>"+esc(hint)+"</small>":"");root.append(d);
        }
    }
    function current(){return groups.find(g=>g.key===selected);}
    function render(){
        document.querySelectorAll("#bq-tabs button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.mode===tab)));
        by("charts").hidden=mode==="pair";by("pair-panel").hidden=mode!=="pair";
        const linked=population.filter(r=>mode==="pair"?r.melt&&r.heat:r[mode]);
        const visible=groups.flatMap(g=>g.rows),summary=BatchQualityMath.summarize(visible);
        cards(by("overview"),[["قطعات دارای آزمون",n(population.length)],["انتساب معتبر",n(linked.length),percent(population.length?linked.length/population.length:null)+" از جامعه"],
            [mode==="pair"?"ترکیب‌های قابل نمایش":"بچ‌های قابل نمایش",n(groups.length)],
            ["میانگین "+metric.toUpperCase(),n(summary.props[metric].mean),n(summary.props[metric].n)+" اندازه‌گیری"],
            [basis==="FIRST"?"تأیید کشش اول":"تأیید آزمون منتخب",percent(summary.rate),n(summary.approved)+" از "+n(summary.approved+summary.rejected)+" تعیین‌تکلیف‌شده"]]);
        const missing=population.filter(r=>mode==="pair"?r.meltLink==="MISSING"||r.heatLink==="MISSING":r[mode+"Link"]==="MISSING").length;
        const ambiguous=population.filter(r=>mode==="pair"?r.meltLink==="AMBIGUOUS"||r.heatLink==="AMBIGUOUS":r[mode+"Link"]==="AMBIGUOUS").length;
        by("coverage").textContent="فاقد سابقه قابل انتساب: "+n(missing)+" · انتساب مبهم: "+n(ambiguous)+" (ممکن است هم‌پوشانی داشته باشند) · حذف‌شده با حداقل تعداد داده: "+n(linked.length-visible.length)+" قطعه";
        if(mode==="pair")matrix();else charts();
        groupTable();detail();
    }
    function svgEl(tag,attrs,text){
        const e=document.createElementNS("http://www.w3.org/2000/svg",tag);
        for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(text!=null)e.textContent=text;return e;
    }
    function mark(svg,g,attrs,tag="rect",title=""){
        const el=svgEl(tag,attrs);el.append(svgEl("title",{},title||label(g)));el.addEventListener("click",()=>select(g.key));
        el.setAttribute("tabindex","0");el.setAttribute("role","button");el.setAttribute("aria-label",label(g));el.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();select(g.key);}});svg.append(el);return el;
    }
    function charts(){
        const subset=sorted().slice(groupPage*chartSize,(groupPage+1)*chartSize),data=subset.filter(g=>g.props[metric].n);
        const mean=by("mean"),box=by("box");mean.replaceChildren();box.replaceChildren();
        if(!data.length){by("chart-note").textContent="داده کافی برای نمودار وجود ندارد.";return;}
        by("chart-note").textContent="صفحه "+n(groupPage+1)+" · "+unit(metric)+" · کلیک روی نمودار برای مشاهده جزئیات";
        const height=Math.max(180,48*data.length+45);
        mean.setAttribute("viewBox","0 0 600 "+height);box.setAttribute("viewBox","0 0 600 "+height);
        const max=Math.max(1,...data.map(g=>g.props[metric].mean));
        const lo=Math.min(...data.map(g=>g.props[metric].min)),hi=Math.max(...data.map(g=>g.props[metric].max));
        const xp=v=>160+(hi===lo ? 0.5 :(v-lo)/(hi-lo))*395;
        for(let i=0;i<5;i++){
            const x=160+i*395/4;
            box.append(svgEl("line",{x1:x,x2:x,y1:5,y2:height-35,stroke:"currentColor",opacity:".12"}),svgEl("text",{x,y:height-10,fill:"currentColor","text-anchor":"middle","font-size":11},n(lo+(hi-lo)*i/4)));
        }
        data.forEach((g,i)=>{
            const s=g.props[metric],y=20+i*48,chosen=g.key===selected,color=chosen?"var(--color-accent,#6b5ef7)":"var(--color-accent-2,#3a70dd)";
            const short=label(g).length>22?label(g).slice(0,20)+"…":label(g);
            for(const svg of [mean,box])svg.append(svgEl("text",{x:150,y:y+14,fill:"currentColor","text-anchor":"end","font-size":12},short),svgEl("text",{x:150,y:y+29,fill:"currentColor","text-anchor":"end","font-size":10,opacity:".65"},"n="+s.n));
            mark(mean,g,{x:160,y,width:Math.max(2,s.mean/max*350),height:22,rx:5,fill:color,opacity:chosen?1:.6},"rect",label(g)+" · "+n(s.mean));
            mean.append(svgEl("text",{x:Math.min(570,170+s.mean/max*350),y:y+15,fill:"currentColor","font-size":12},n(s.mean)));
            const cy=y+14;
            box.append(svgEl("line",{x1:xp(s.low),x2:xp(s.high),y1:cy,y2:cy,stroke:color,"stroke-width":2}));
            for(const val of [s.low,s.high])box.append(svgEl("line",{x1:xp(val),x2:xp(val),y1:cy-7,y2:cy+7,stroke:color,"stroke-width":1.5}));
            mark(box,g,{x:xp(s.q1)-1,y:cy-10,width:Math.max(3,xp(s.q3)-xp(s.q1)+2),height:20,rx:3,fill:color,"fill-opacity":".25",stroke:color},"rect",label(g)+" · میانه "+n(s.median)+" · n="+s.n);
            box.append(svgEl("line",{x1:xp(s.median),x2:xp(s.median),y1:cy-10,y2:cy+10,stroke:color,"stroke-width":2}));
            for(const v of s.outliers.slice(0,100))box.append(svgEl("circle",{cx:xp(v),cy,r:2,fill:color}));
        });
    }
    function button(text,fn,disabled=false){
        const b=document.createElement("button");b.type="button";b.className="btn btn-secondary btn-sm";b.textContent=text;b.disabled=disabled;b.onclick=fn;return b;
    }
    function pagination(root,page,total,size,fn){
        root.replaceChildren(button("قبلی",()=>fn(page-1),page===0),button("بعدی",()=>fn(page+1),(page+1)*size>=total));
        const s=document.createElement("span");s.textContent="صفحه "+n(page+1)+" از "+n(Math.max(1,Math.ceil(total/size)));root.append(s);
    }
    function matrix(){
        const root=by("matrix");root.replaceChildren();
        by("matrix-title").textContent=tab==="sequence"?"ماتریس ترکیب کوره‌های مرحله اول و دوم":"ماتریس ترکیب شناسنامه ذوب و بچ عملیات حرارتی";
        const melts=[...new Map(groups.map(g=>[g.melt.id,g.melt])).values()].sort((a,b)=>a.code.localeCompare(b.code));
        const heats=[...new Map(groups.map(g=>[g.heat.id,g.heat])).values()].sort((a,b)=>a.code.localeCompare(b.code));
        const m=melts.slice(meltPage*matrixSize,(meltPage+1)*matrixSize),h=heats.slice(heatPage*matrixSize,(heatPage+1)*matrixSize);
        const map=new Map(groups.map(g=>[g.key,g])),values=groups.map(g=>g.props[metric].mean).filter(Number.isFinite);
        const lo=values.length?Math.min(...values):0,hi=values.length?Math.max(...values):1;
        const table=document.createElement("table"),head=table.createTHead().insertRow();head.append(Object.assign(document.createElement("th"),{textContent:tab==="sequence"?"اول / دوم":"ذوب / کوره"}));
        for(const x of h)head.append(Object.assign(document.createElement("th"),{textContent:x.code}));
        const body=table.createTBody();
        for(const x of m){
            const tr=body.insertRow();tr.append(Object.assign(document.createElement("th"),{textContent:x.code}));
            for(const y of h){
                const td=tr.insertCell(),g=map.get(x.id+"|"+y.id);
                if(!g||!g.props[metric].n){td.textContent="—";continue;}
                const s=g.props[metric],v=hi===lo ? 0.5 :(s.mean-lo)/(hi-lo);
                const b=button(n(s.mean)+" · n="+n(s.n),()=>select(g.key));b.className="bq-cell";b.style.setProperty("--bq-strength",String(12+v*60)+"%");b.setAttribute("aria-pressed",String(g.key===selected));b.title=label(g)+" · "+unit(metric);td.append(b);
            }
        }
        root.append(table);by("matrix-legend").textContent=values.length?"کم‌رنگ: "+n(lo)+" · پررنگ: "+n(hi)+" "+unit(metric)+"؛ شدت رنگ به معنی پذیرش یا رد نیست.":"ترکیب دارای داده یافت نشد.";
        const p=by("matrix-pager");p.replaceChildren();
        for(const [name,pg,total,fn] of [[tab==="sequence"?"مرحله اول":"ذوب",meltPage,melts.length,v=>meltPage=v],[tab==="sequence"?"مرحله دوم":"کوره",heatPage,heats.length,v=>heatPage=v]]){
            const d=document.createElement("div");d.className="bq-pager";d.append(name);const nav=document.createElement("div");nav.className="bq-pager";pagination(nav,pg,total,matrixSize,v=>{fn(v);matrix();});d.append(nav);p.append(d);
        }
    }
    function table(root,headers,items,action){
        root.replaceChildren();const t=document.createElement("table"),h=t.createTHead().insertRow();
        for(const title of headers)h.append(Object.assign(document.createElement("th"),{textContent:title}));
        const b=t.createTBody();
        for(const item of items){const tr=b.insertRow();for(const v of item.values)tr.insertCell().textContent=v??"—";if(action)tr.insertCell().append(action(item));}
        root.append(t);
    }
    function groupTable(){
        const all=sorted(),items=all.slice(groupPage*chartSize,(groupPage+1)*chartSize);
        table(by("group-table"),["بچ","قطعات","n معتبر","میانگین","میانه","SD","تأیید / تعیین‌تکلیف","جزئیات"],items.map(g=>({g,values:[label(g),n(g.count),n(g.props[metric].n),n(g.props[metric].mean),n(g.props[metric].median),n(g.props[metric].sd),percent(g.rate)]})),item=>button(item.g.key===selected?"انتخاب‌شده":"مشاهده",()=>select(item.g.key)));
        pagination(by("group-pager"),groupPage,all.length,chartSize,p=>{groupPage=p;if(mode!=="pair")charts();groupTable();});
    }
    function detail(){
        const g=current(),root=by("detail");root.replaceChildren();by("pieces").replaceChildren();by("pager").replaceChildren();by("csv").disabled=!g;
        if(!g){root.textContent="بچی مطابق فیلترها یافت نشد.";return;}
        const h=document.createElement("h3");h.textContent="شناسنامه تحلیلی "+label(g);root.append(h);
        const desc=document.createElement("p");desc.className="bq-muted";
        desc.textContent=[tab==="sequence"?"مرحله اول "+day(g.melt.date)+" · دما "+n(g.melt.temperature)+" °C · مدت "+n(g.melt.hours)+" ساعت":g.melt?"ذوب: "+day(g.melt.date)+" · کوره "+n(g.melt.furnaceNumber)+" · بچ شمش "+(g.melt.primaryBatch||"—")+" · بچ برگشتی "+(g.melt.recycledBatch||"—"):null,
            g.heat?"عملیات حرارتی: "+day(g.heat.date)+" · "+(g.heat.furnaceSize||"—")+" · دما "+n(g.heat.temperature)+" °C · مدت "+n(g.heat.hours)+" ساعت":null].filter(Boolean).join(" | ");root.append(desc);
        const d=document.createElement("div");d.className="bq-kpis";cards(d,[["قطعات دارای آزمون",n(g.count)],...BatchQualityMath.metrics.map(k=>["میانگین "+k.toUpperCase(),n(g.props[k].mean),"n="+n(g.props[k].n)]),
            ["تأیید",n(g.approved)],["مردود",n(g.rejected)],["سایر وضعیت‌ها",n(g.other)],["نرخ تأیید تعیین‌تکلیف‌شده",percent(g.rate)]]);root.append(d);
        const bar=document.createElement("div");bar.className="bq-statusbar";
        for(const [status,count,color] of [["تأیید",g.approved,"var(--color-success)"],["مردود",g.rejected,"var(--color-danger)"],["سایر",g.other,"var(--color-border-strong)"]]){
            const span=document.createElement("span");span.style.width=count/g.count*100+"%";span.style.background=color;span.title=status+": "+n(count);bar.append(span);}
        root.append(bar);
        if(chemistryAllowed){
            const c=BatchQualityMath.chemistry(g.rows),p=document.createElement("p");p.textContent="کوانتومتری ثبت‌شده پیش از آزمون: "+n(c.n)+" از "+n(g.count)+" قطعه؛ میانگین صرفاً نمونه‌های اندازه‌گیری‌شده";root.append(p);
            const chem=document.createElement("div");chem.className="bq-kpis";cards(chem,Object.entries(c.props).map(([k,s])=>[k.toUpperCase()+" (%)",n(s.mean),"n="+n(s.n)]));root.append(chem);
        }
        const note=document.createElement("p");note.className="bq-muted";note.textContent="نتیجه آماری، رتبه کیفی یا اثبات علت و معلول نیست؛ مقایسه پروژه‌ها و مراحل مشابه اهمیت دارد.";root.append(note);
        const items=g.rows.slice(tablePage*pageSize,(tablePage+1)*pageSize);
        table(by("pieces"),["پروژه","نام قطعه","ردیف","شماره","آزمون","UTS","YS","EL","HB","Q","وضعیت","ذوب","مرحله اول","مرحله دوم عادی","پیرسازی","کوره منتخب","مرحله حرارتی","پروفایل"],
            items.map(r=>({r,values:[r.project,r.part,n(r.definitionRow),n(r.number),n(r.testIndex)+" · "+day(r.recordedAt),...BatchQualityMath.metrics.map(k=>n(r[k])),states[r.status]||r.status,(tab==="sequence"?r.sourceMelt:r.melt)?.code||links[tab==="sequence"?r.sourceMeltLink:r.meltLink],...codes(r),r.heat?.code||links[r.heatLink],r.heat?.stage||"—"]})),item=>button("پروفایل",()=>openPieceProfile(item.r.pieceId)));
        pagination(by("pager"),tablePage,g.rows.length,pageSize,p=>{tablePage=p;detail();});
    }
    function csv(){
        const g=current();if(!g||!hasPermission("VIEW_DASHBOARD"))return;
        const quote=v=>{let s=String(v??"");if(/^\s*[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
        const header=["project","part","definitionRow","pieceNumber","testIndex","recordedAt",...BatchQualityMath.metrics,"status","melt","first","second","aging","heat","heatStage","meltLink","heatLink"];
        const data=[header,...g.rows.map(r=>[r.project,r.part,r.definitionRow,r.number,r.testIndex,r.recordedAt,...BatchQualityMath.metrics.map(k=>r[k]),r.status,(tab==="sequence"?r.sourceMelt:r.melt)?.code,...codes(r),r.heat?.code,r.heat?.stage,tab==="sequence"?r.sourceMeltLink:r.meltLink,r.heatLink])].map(a=>a.map(quote).join(",")).join("\r\n");
        const url=URL.createObjectURL(new Blob(["\uFEFF",data],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="batch-quality.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    function init(){
        attachPersianDatePicker(by("from"),{editable:true});attachPersianDatePicker(by("to"),{editable:true});
        by("apply").onclick=load;by("metric").onchange=rebuild;by("min").onchange=rebuild;by("stage").onchange=rebuild;by("sort").onchange=()=>{groupPage=0;render();};
        by("tabs").addEventListener("click",e=>{const btn=e.target.closest("button[data-mode]");if(btn){tab=btn.dataset.mode;stageOptions();rebuild();}});
        by("csv").onclick=csv;by("back").onclick=()=>document.getElementById("nav-btn-dashboard").click();
        document.getElementById("btn-dashboard-batch-quality").addEventListener("click",open);
    }
    document.addEventListener("DOMContentLoaded",init);
    return {open,close,init};
})();
