const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "../../main/resources/static");
(async () => {
    const browser = await chromium.launch({executablePath:process.env.CHROME_BIN});
    try {
        const page=await browser.newPage({viewport:{width:1280,height:900}});
        const errors=[],saved=[];
        const rows=["CERTAIN","CERTAIN","CERTAIN","REVIEW","CONFLICT","UNKNOWN"].map((status,i)=>({
            id:"id"+i,code:"HT-"+(121+i),date:"2026-09-10",pieces:2,status,snapshot:"s"+i,
            suggestion:["FIRST","SECOND","AGING","FIRST",null,null][i]
        }));
        page.on("pageerror",e=>errors.push(e.message));
        await page.route("https://heat.test/**",async route=>{
            const req=route.request(),p=new URL(req.url()).pathname;
            if(!p.startsWith("/api/"))return route.fulfill({path:path.join(root,p==="/"?"index.html":p)});
            if(p.endsWith("/review")){
                if(req.method()==="POST"){
                    const data=req.postDataJSON();saved.push(data);
                    for(const choice of data.choices)Object.assign(rows.find(r=>r.id===choice.id),{current:choice.kind,status:"CONFIRMED"});
                    return route.fulfill({json:data.choices.length});
                }
                return route.fulfill({json:rows});
            }
            if(p.endsWith("/archive"))return route.fulfill({json:{items:[],totalPages:1}});
            if(p.endsWith("/next-code"))return route.fulfill({json:{code:"HT-135"}});
            if(p.endsWith("/by-code"))return route.fulfill({status:204});
            if(p.endsWith("/id4"))return route.fulfill({json:{batchCode:"HT-125",treatmentDate:"2026-09-10",
                pieces:["اول","مرحله دوم"].map((t,i)=>({treatmentStage:t,pieceNumber:i+1,rowNum:3,projectCode:"P1"}))}});
            return route.fulfill({json:[]});
        });
        await page.goto("https://heat.test/");
        await page.evaluate(async()=>{
            AuthState.user={username:"test",role:"MANAGER",permissions:[]};
            await openFurnaceDashboardModal();
        });
        assert.equal(await page.inputValue("#heat-log-stage"),"مرحله اول");
        await page.click('[data-heat-group="SECOND"]');
        assert.equal(await page.inputValue("#heat-log-stage"),"مرحله دوم");
        await page.selectOption("#heat-log-kind","AGING");
        assert.equal(await page.inputValue("#heat-log-stage"),"");
        await page.selectOption("#heat-log-stage","مرحله سوم");
        assert.ok(await page.locator("#heat-log-disposition").evaluate(e=>e.required));
        await page.click("#btn-heat-batch-archive");
        await page.click("#heat-review-open");
        await page.waitForSelector("#hr-list tbody");
        assert.equal(await page.locator("#hr-list tbody tr").count(),6);
        await page.selectOption("#hr-filter","CONFLICT");
        assert.equal(await page.locator("#hr-list tbody tr").count(),1);
        await page.click("[data-review]");
        await page.waitForSelector("#hr-edit");
        assert.match(await page.locator(".heat-review").innerText(),/مرحله دوم/);
        await page.selectOption("#hr-kind","SECOND");
        await page.fill("#hr-reason","بررسی سوابق");
        await page.click("#hr-edit button.btn-primary");
        await page.waitForSelector("#hr-all");
        assert.equal(saved[0].automatic,false);
        assert.equal(saved[0].choices[0].id,"id4");
        page.on("dialog",d=>d.accept());
        await page.click("#hr-all");
        await page.waitForFunction(()=>document.querySelector("#hr-list tbody")?.rows.length===2);
        assert.deepEqual(saved[1].choices.map(c=>c.id),["id0","id1","id2"]);
        await page.setViewportSize({width:390,height:844});
        assert.ok(await page.locator(".heat-review").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
        assert.deepEqual(errors,[]);
        console.log("Heat review passed, manual and certain-only bulk, furnace groups and mobile");
    } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
