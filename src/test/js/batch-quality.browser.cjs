const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright");
(async()=>{
    const root=path.resolve(__dirname,"../../main/resources/static"),out=path.resolve(__dirname,"../../../target/batch-quality-preview");
    fs.mkdirSync(out,{recursive:true});
    const html=fs.readFileSync(path.join(root,"index.html"),"utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,"");
    const rows=Array.from({length:48},(_,i)=>{
        const m=Math.floor(i/12),h=i%3,j=i%12;
        const ys=208+m*15+h*8+(j%4)*3,el=4+h*.5+(j%4)*.25;
        return {pieceId:"synthetic-"+i,testId:"test-"+i,project:m===3?"P-208":"P-104",part:"پوسته آزمایشی",definitionRow:1,number:101+i,testIndex:1,recordedAt:"2026-09-26T10:00:00",
            nextStage:j===1?"AGING":"APPROVED",status:j===0?"PENDING_REVIEW":j===1?"REJECTED":"APPROVED",uts:ys+55,ys,el,hb:80+m*4,q:el/(36-.064*ys),
            melt:{id:"m"+m,code:"MELT-"+(201+m),date:"2026-09-20",furnaceNumber:1,primaryBatch:"INGOT-"+m},
            heat:{id:"h"+h,code:"HT-"+(101+h),date:"2026-09-24",temperature:175,hours:3+h,furnaceSize:"۱ متری",stage:"مرحله دوم"},
            heatByKind:{FIRST:{batch:{id:"a"+m,code:"FIRST-"+m,date:"2026-09-21"},state:"LINKED"},
                SECOND:{batch:{id:"b"+h,code:"SECOND-"+h,temperature:175,hours:3+h,date:"2026-09-23"},state:"LINKED"},
                AGING:{batch:null,state:"MISSING"}},
            meltLink:"LINKED",heatLink:"LINKED",chemistry:j%4===0?{date:"2026-09-21",al:92,si:7.2,mg:.55,cu:.02,fe:.14,mn:.01,zn:.01,ti:.07}:null};
    });
    const types={".css":"text/css",".woff2":"font/woff2",".woff":"font/woff",".png":"image/png",".svg":"image/svg+xml",".ttf":"font/ttf"};
    const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
    try{
        const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),errors=[],requests=[];
        page.on("pageerror",e=>errors.push(e.message));
        await page.route("https://batch.test/**",async route=>{
            const url=new URL(route.request().url());
            if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:html});
            if(url.pathname==="/api/batch-quality"){
                requests.push(url);const project=url.searchParams.get("project");
                return route.fulfill({json:{rows:project?rows.filter(r=>r.project===project):rows,chemistryAllowed:true}});
            }
            const f=path.resolve(root,"."+url.pathname);
            if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())
                return route.fulfill({body:fs.readFileSync(f),contentType:types[path.extname(f)]||"application/octet-stream"});
            return route.fulfill({status:404,body:""});
        });
        await page.goto("https://batch.test/");
        for(const js of ["jalali.js","persian-datepicker.js","api.js","auth.js","app.js","mechanical-routes.js","batch-quality-math.js","batch-quality.js"])
            await page.addScriptTag({path:path.join(root,"js",js)});
        await page.evaluate(()=>{
            AuthState.user={role:"MANAGER",permissions:[]};
            document.getElementById("login-screen").style.display="none";
            document.getElementById("app-shell").classList.remove("hidden");
            document.getElementById("app-shell").style.display="block";
            document.getElementById("nav-btn-dashboard").onclick=()=>showSection("dashboard-section");
            window.openPieceProfile=id=>window.lastOpenedPiece=id;
            BatchQuality.init();
            const label=document.createElement("span");label.textContent="پیش‌نمایش با داده‌های آزمایشی";label.className="bq-muted";
            document.querySelector(".bq-heading>div").append(label);
            document.getElementById("btn-dashboard-batch-quality").click();
        });
        await page.locator("#bq-mean [role=button]").first().waitFor();
        assert.equal(await page.locator("#bq-mean [role=button]").count(),4);
        assert.equal(await page.locator("#bq-box [role=button]").count(),4);
        assert.equal(await page.locator("#bq-pieces tbody tr").count(),12);
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:path.join(out,"melt.png"),fullPage:true});
        await page.locator("#bq-pieces td:last-child button").first().click();
        assert.match(await page.evaluate(()=>window.lastOpenedPiece),/^synthetic-/);
        await page.locator("#bq-pieces .route-code").first().click();
        assert.match(await page.locator(".route-dialog").innerText(),/FIRST-/);
        await page.locator(".route-dialog button").click();
        await page.locator('#bq-tabs [data-mode="allRoutes"]').click();
        assert.equal(await page.locator("#bq-pieces tbody tr").count(),48);
        await page.locator('#bq-tabs [data-mode="triple"]').click();
        assert.equal(await page.locator("#bq-matrix .bq-cell").count(),12);
        await page.locator("#bq-metric").selectOption("agingRate");
        assert.equal(await page.locator("#bq-matrix .bq-cell").count(),12);
        await page.locator('#bq-route-fields [data-field="FIRST"] summary').click();
        for(const code of ["FIRST-0","FIRST-1"])await page.locator('#bq-route-fields [value="'+code+'"]').check();
        assert.equal(await page.locator("#bq-matrix .bq-cell").count(),6);
        await page.locator("#bq-cycle").selectOption("SECOND");
        await page.locator("#bq-h0").fill("5");
        assert.equal(await page.locator("#bq-matrix .bq-cell").count(),2);
        const workbook=page.waitForEvent("download");
        await page.locator("#bq-excel").click();
        const xml=fs.readFileSync(await (await workbook).path(),"utf8");
        assert.match(xml,/FIRST-1/);assert.doesNotMatch(xml,/FIRST-2/);
        await page.locator("#bq-reset-route").click();
        await page.locator("#bq-metric").selectOption("ys");
        for(const [tab,count] of [["FIRST",4],["SECOND",3],["AGING",0]]){
            await page.locator(`#bq-tabs [data-mode="${tab}"]`).click();
            assert.equal(await page.locator("#bq-mean [role=button]").count(),count);
        }
        await page.locator('#bq-tabs [data-mode="sequence"]').click();
        assert.equal(await page.locator("#bq-matrix .bq-cell").count(),12);
        assert.match(await page.locator("#bq-pieces").innerText(),/MELT-/);
        await page.locator('#bq-tabs [data-mode="heat"]').click();
        assert.equal(await page.locator("#bq-mean [role=button]").count(),3);
        await page.screenshot({path:path.join(out,"heat.png"),fullPage:true});
        await page.locator('#bq-tabs [data-mode="pair"]').click();
        assert.equal(await page.locator("#bq-matrix .bq-cell").count(),12);
        await page.locator("#bq-matrix .bq-cell").last().click();
        assert.equal(await page.locator("#bq-pieces tbody tr").count(),4);
        const dl=page.waitForEvent("download");await page.locator("#bq-csv").click();const f=await dl;
        assert.match(fs.readFileSync(await f.path(),"utf8"),/MELT-/);
        await page.screenshot({path:path.join(out,"matrix.png"),fullPage:true});
        await page.locator("#bq-min").selectOption("5");
        assert.equal(await page.locator("#bq-matrix .bq-cell").count(),0);
        await page.locator("#bq-min").selectOption("1");
        await page.locator("#bq-project").fill("P-208");await page.locator("#bq-apply").click();
        await page.waitForFunction(()=>document.querySelectorAll("#bq-matrix .bq-cell").length===3);
        assert.equal(requests.at(-1).searchParams.get("project"),"P-208");
        await page.locator('#bq-tabs [data-mode="melt"]').click();
        await page.setViewportSize({width:390,height:844});
        assert.ok(await page.locator("#batch-quality-section").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
        await page.screenshot({path:path.join(out,"mobile.png"),fullPage:true});
        await page.locator("#bq-back").click();
        assert.equal(await page.locator("#batch-quality-section").evaluate(e=>e.classList.contains("active")),false);
        await page.evaluate(()=>document.getElementById("btn-dashboard-rejections").click());
        await page.locator("#bq-risk-table tbody tr").first().waitFor();
        assert.equal(await page.locator("#bq-tabs").isVisible(),false);
        assert.match(await page.locator("#bq-risk-table tbody tr").first().innerText(),/SECOND-1/);
        assert.ok(await page.locator("#bq-risk-table .elevated").count()>0);
        assert.ok(await page.locator("#batch-quality-section").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
        await page.screenshot({path:path.join(out,"risk.png"),fullPage:true});
        await page.locator("#bq-back").click();
        assert.deepEqual(errors,[]);
        console.log("Batch quality browser passed: all modes, metric charts, filters, details, CSV, mobile.");
    }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
