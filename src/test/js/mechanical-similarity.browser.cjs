const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
    const root = path.resolve(__dirname, "../../main/resources/static");
    const out = path.resolve(__dirname, "../../../target/mechanical-similarity-preview");
    fs.mkdirSync(out,{recursive:true});
    const html = fs.readFileSync(path.join(root,"index.html"),"utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,"");
    const rows = Array.from({length:48},(_,i)=>{
        const g=Math.floor(i/12), j=i%12;
        return {pieceId:"synthetic-"+i,testId:"test-"+i,project:g===3?"P-208":"P-104",part:g===3?"بدنه آزمایشی":"پوسته آزمایشی",number:101+i,definitionRow:1,
            testIndex:1,recordedAt:"2026-09-26T10:00:00",status:"APPROVED",samples:2,
            uts:[285,310,330,350][g]+(j%4)*1.5,ys:[198,235,265,295][g]+Math.floor(j/4)*3,el:[3,7,9,4.5][g]+(j%4)*.1,hb:80+g*6,
            melt:[{code:"MELT-"+(100+g+(j%5===0?4:0)),date:"2026-09-20",stage:null}],
            heat:[{kind:"SECOND",code:"HT-"+(200+g+(j%6===0?4:0)),date:"2026-09-24",stage:"مرحله دوم"}]};
    });
    const types={".css":"text/css",".woff2":"font/woff2",".woff":"font/woff",".png":"image/png",".svg":"image/svg+xml",".ttf":"font/ttf"};
    const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
    try{
        const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});
        const errors=[],requests=[];
        page.on("pageerror",e=>errors.push(e.message));
        await page.route("https://similarity.test/**",async route=>{
            const url=new URL(route.request().url());
            if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:html});
            if(url.pathname==="/api/batch-quality"){
                return route.fulfill({json:{rows:rows.map((r,i)=>({...r,melt:{id:"m"+i%3}})),chemistryAllowed:true}});
            }
            if(url.pathname==="/api/mechanical-similarity"){
                requests.push(url);
                const project=url.searchParams.get("project");
                const selected=project?rows.filter(r=>r.project===project):rows;
                return route.fulfill({json:{eligibleTests:selected.length,excludedTests:0,rows:selected}});
            }
            const f=path.resolve(root,"."+url.pathname);
            if(f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())
                return route.fulfill({body:fs.readFileSync(f),contentType:types[path.extname(f)]||"application/octet-stream"});
            return route.fulfill({status:404,body:""});
        });
        await page.goto("https://similarity.test/");
        for(const js of ["jalali.js","persian-datepicker.js","api.js","auth.js","app.js","mechanical-routes.js","mechanical-similarity-math.js","mechanical-similarity.js"])
            await page.addScriptTag({path:path.join(root,"js",js)});
        await page.evaluate(()=>{
            AuthState.user={role:"MANAGER",permissions:[]};
            document.getElementById("login-screen").style.display="none";
            document.getElementById("app-shell").classList.remove("hidden");
            document.getElementById("app-shell").style.display="block";
            document.getElementById("btn-dashboard-mechanical-similarity").classList.remove("hidden");
            document.getElementById("dashboard-tab-reports").hidden=false;
            document.getElementById("dashboard-tab-overview")?.setAttribute("hidden","");
            document.getElementById("nav-btn-dashboard").onclick=()=>showSection("dashboard-section");
            window.openPieceProfile=id=>{window.lastOpenedPiece=id;};
            MechanicalSimilarity.init();
            showSection("dashboard-section");
            const label=document.createElement("span");
            label.textContent="پیش‌نمایش با داده‌های آزمایشی";
            label.style.cssText="font-size:13px;font-weight:600;color:var(--color-info-text)";
            document.querySelector(".ms-header>div").append(label);
        });
        await page.evaluate(()=>document.getElementById("btn-dashboard-mechanical-similarity").click());
        await page.locator(".ms-group").first().waitFor();
        assert.equal(await page.locator(".ms-group").count(),4);
        assert.equal(await page.locator("#ms-chart circle").count(),48);
        assert.equal(await page.locator("#ms-common .ms-common-card").count(),7);
        assert.match(await page.locator("#ms-common .ms-common-card").nth(2).innerText(),/HT-/);
        assert.doesNotMatch(await page.locator("#ms-common .ms-common-card").nth(1).innerText(),/HT-/);
        assert.equal(await page.locator("#ms-table tbody tr").count(),12);
        await page.locator(".ms-group").nth(2).click();
        assert.equal(await page.locator(".ms-group").nth(2).getAttribute("aria-pressed"),"true");
        await page.evaluate(()=>document.fonts.ready);
        await page.screenshot({path:path.join(out,"desktop.png"),fullPage:true});
        await page.locator("#ms-table tbody td:last-child button").first().click();
        assert.match(await page.evaluate(()=>window.lastOpenedPiece),/^synthetic-/);
        await page.locator("#ms-target").selectOption("synthetic-24");
        await page.locator("#ms-search").click();
        assert.ok(await page.locator("#ms-table tbody tr").count()>0);
        const dl=page.waitForEvent("download");
        await page.locator("#ms-csv").click();
        const file=await dl;
        const csv=fs.readFileSync(await file.path(),"utf8");
        assert.ok(csv.startsWith("\ufeff"));
        assert.match(csv,/MELT-/);
        await page.screenshot({path:path.join(out,"similar-pieces.png"),fullPage:true});
        await page.locator("#ms-route summary").click();
        await page.locator('#ms-route [value="melt"]').check();
        await page.locator("#ms-route-search").click();
        await page.locator("#ms-table th").getByText("ΔYS",{exact:true}).waitFor();
        assert.equal(await page.locator("#ms-table tbody tr").count(),15);
        await page.locator("#ms-project").fill("P-208");
        await page.locator("#ms-apply").click();
        await page.waitForFunction(()=>document.querySelector("#ms-chart").querySelectorAll("circle").length===12);
        assert.equal(requests.at(-1).searchParams.get("project"),"P-208");
        await page.locator("#ms-project").fill("");
        await page.locator("#ms-apply").click();
        await page.waitForFunction(()=>document.querySelector("#ms-chart").querySelectorAll("circle").length===48);
        await page.setViewportSize({width:390,height:844});
        assert.ok(await page.locator("#mechanical-similarity-section").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
        await page.screenshot({path:path.join(out,"mobile.png"),fullPage:true});
        await page.locator("#ms-back").click();
        assert.equal(await page.locator("#mechanical-similarity-section").evaluate(e=>e.classList.contains("active")),false);
        assert.equal(await page.locator("#ms-chart circle").count(),0);
        assert.deepEqual(errors,[]);
        console.log("Mechanical similarity browser passed (synthetic API, charts, groups, search, CSV, filters, profile and mobile).");
    }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
