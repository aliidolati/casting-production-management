// Run only in the isolated screenshot branch. All sample data lives inside this fixture.
module.exports = async function capture(browser, root, out) {
    const fs = require('node:fs');
    const path = require('node:path');
    const page = await browser.newPage({viewport:{width:1540,height:1100},locale:'fa-IR',timeZoneId:'Asia/Tehran',reducedMotion:'reduce'});
    const source = fs.readFileSync(path.join(root,'index.html'),'utf8');
    const html = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
    await page.route('**/*',route=>{
        const url=new URL(route.request().url());
        if(url.origin!=='https://foundry.test') return route.abort();
        if(url.pathname==='/') return route.fulfill({contentType:'text/html',body:html});
        if(!/^\/(css|js|fonts|img)\/[\w.-]+$/.test(url.pathname))return route.abort();
        return route.fulfill({path:path.join(root,url.pathname)});
    });
    page.on('pageerror',error=>console.log('Preview error',error.message));
    await page.goto('https://foundry.test/');
    // Same stylesheet and script files as the application. Do not initialize a real session.
    const files=['theme-definitions','theme-manager','jalali','persian-datepicker','api','auth','app','dashboard','dashboard-experience','radiography','heat-treatment','heat-treatment-log','rough-machining','scrap','welding-station','notes','welding-map','tensile','production-flow','piece-workspace','tracking','smart-watch','notifications','users','tasks-common','tasks','profile','melt-passport','theme-selector','workspace-layout'];
    for(const file of files) await page.addScriptTag({url:'https://foundry.test/js/'+file+'.js'});
    const size = (width,height)=>page.setViewportSize({width,height});
    async function shot(name,fullPage=true) {
        await page.evaluate(async()=>{ await document.fonts.ready; window.scrollTo(0,0); });
        await page.waitForTimeout(340);
        await page.screenshot({path:path.join(out,'foundry-'+name+'.png'),fullPage,animations:'disabled'});
        console.log('Captured',name);
    }
    const theme=id=>page.evaluate(id=>ThemeManager.apply(id,{persist:false,animate:false}),id);
    await page.evaluate(async()=>{
        const user={role:'MANAGER',username:'demo',fullName:'مدیر نمونه',id:'preview',permissions:[],active:true,department:'کنترل کیفیت',createdAt:'2025-03-26T08:30:00',lastActivityAt:'2026-12-18T15:40:00',
          stats:{openTasks:2,dueToday:1,overdue:0,inProgress:1,waiting:1,completed:18,completionRate:90}};
        const tasks=['تأیید نتایج تست کشش پروانه توربین','بررسی نقشه جوش پوسته پمپ'].map((title,i)=>({id:'job-'+i,title,priority:i?'MEDIUM':'HIGH',status:i?'WAITING':'IN_PROGRESS',assignee:user,dueDate:i?'2026-12-21':'2026-12-18'}));
        const jobs={items:tasks,totalElements:2,totalPages:1,page:0,size:10};
        const pieces=['پروانه توربین','پوسته پمپ','بدنه شیر','دریچه محفظه','چرخ‌دنده','پوسته گیربکس','پایه موتور','فلنج اتصال','پروانه پمپ','سرسیلندر'].map((pieceName,i)=>({
          id:'piece-'+i,pieceId:'piece-'+i,projectCode:['TR-267','PC-104','VL-312','TR-267','GB-120'][i%5],pieceName,pieceNumber:[7451,3824,7420,7478,1650,3822,7345,2091,7461,7358][i],
          currentStage:['TENSILE','WELDING','ROUGH_MACHINING','RADIOGRAPHY','HEAT_TREATMENT','WELDING','SHOT_BLASTING','RADIOGRAPHY','CASTING','READY'][i],
          daysInStage:12-i,daysInSubStage:8-i%6,defectType:i===1?'تخلخل':'ترک',processDate:'2026-12-14',createdAt:'2026-11-27T09:10:00',currentStageEnteredAt:'2026-12-14T08:05:00',
          hasDrawing:true,radiographySubStage:i===3?'SHOT':'INTERPRETATION',roughMachiningSubStage:'MACHINING',heatTreatmentSubStage:'STAGE_2',
          minUts:550,minYs:320,minEl:12,minHb:190,allowedNextStages:[]}));
        const stageCounts={NOT_STARTED:24,CASTING:16,ROUGH_MACHINING:23,RADIOGRAPHY:28,WELDING:2,HEAT_TREATMENT:18,TENSILE:11,SHOT_BLASTING:7,READY:12,DELIVERED:92,SCRAPPED:3};
        const pick=(...ids)=>ids.map(i=>pieces[i]);
        const pending=[{...pieces[0],belowThreshold:true,waitingDays:4,testIndex:2}];
        const overview={totalProjects:5,totalPieces:236,wipCount:117,wipPercent:49.58,avgCycleTimeDays:16.5,scrapRatePercent:1.42,scrappedInPeriod:3,deliveredInPeriod:92,readyInPeriod:12,shotBlastingInPeriod:114,heatTreatmentStage1InPeriod:132,
          stageCounts,bottleneckStage:{stage:'RADIOGRAPHY',pieceCount:28},bottleneckProject:{projectCode:'TR-267',pieceCount:32},
          needsWelding:pick(1,5),stuckPieces:pick(2,4),stuckThresholdDays:7,subStageThresholdDays:3,awaitingShot:pick(3),awaitingInterpretationOverdue:pick(7),awaitingOperationsOverdue:[],
          recentStageMoves:pick(0,1,2).map((p,i)=>({...p,stage:p.currentStage,changedBy:['آزمایشگاه','کنترل کیفیت','تولید'][i],changedAt:'2026-12-14T0'+(9-i)+':15:00'}))};
        const tests=[{testIndex:2,status:'PENDING_REVIEW',belowThreshold:true,thresholdFailures:['UTS'],samples:[{sampleIndex:1,uts:540,ys:338,el:13,hb:196},{sampleIndex:2,uts:565,ys:349,el:14,hb:198}]}];
        const basis={uts:550,ys:320,el:12,hb:190};
        UserAPI.getProfile=async()=>user;TaskAPI.list=async()=>jobs;UserAPI.getTasks=async()=>jobs;
        NotificationAPI.list=async()=>({unreadCount:2,items:[]});
        DashboardAPI.getOverview=async()=>overview;DashboardState.projectsLoaded=true;
        TensileTestAPI.getPendingReview=async()=>pending;
        PieceAPI.listTracking=async()=>({items:pieces,totalPages:24,page:0,size:10,totalElements:236});
        PieceAPI.getTrackingSummary=async()=>({stageCounts,totalCount:236,inProgressCount:117,notStartedCount:24,deliveredCount:92});
        PieceLimitsAPI.read=async()=>({base:basis,overrides:null,effective:basis,version:1});
        TensileTestAPI.getByPiece=async()=>tests;
        SpectrometryAPI.history=async()=>({items:[{pieceId:'piece-0',testDate:'2026-12-07',al:'92.05',si:'7.10',mg:'0.35',cu:'0.08',fe:'0.18',mn:'0.05',zn:'0.07',ti:'0.12'},{pieceId:'piece-0',testDate:'2026-12-03',al:'92.18',si:'7.00',mg:'0.34',cu:'0.07',fe:'0.20',mn:'0.04',zn:'0.06',ti:'0.11'}],totalPages:1});
        SmartWatchAPI.counts=async()=>({'piece-0':1});
        SmartWatchAPI.stats=async()=>({active:2,matched:1,pieces:2,unread:2,expired:0});
        SmartWatchAPI.catalog=async()=>[{type:'TENSILE_VALUE',label:'تست کشش',options:[{value:'UTS',label:'UTS'},{value:'YS',label:'YS'}]}];
        SmartWatchAPI.list=async()=>({items:['کنترل استحکام کششی','پیگیری تنش تسلیم'].map((title,i)=>({id:'w'+i,targets:[{number:pieces[i].pieceNumber,name:pieces[i].pieceName,project:pieces[i].projectCode}],settings:{title,rule:{type:'TENSILE_VALUE',option:i?'YS':'UTS',operator:'LT',value:i?320:550},expiresAt:'2026-12-30T15:00:00'},status:'ACTIVE',lastChecked:'2026-12-14T09:15:00',lastMatch:i?null:'2026-12-14T08:15:00',matches:i?0:1})),totalPages:1});
        window.openSample=()=>{
            const dates=PRODUCTION_FLOW_STEPS.slice(1,13).map((s,i)=>({stage:s.stage,kind:s.kind,subStage:s.sub,processDate:'2026-12-'+String(i+1).padStart(2,'0')}));
            const history=dates.filter(d=>!d.subStage).map(d=>({...d,changedAt:d.processDate+'T08:00:00',changedBy:d.stage==='TENSILE'?'آزمایشگاه':'تولید'}));
            const sub=dates.filter(d=>d.subStage).map(d=>({...d,changedAt:d.processDate+'T08:00:00',changedBy:d.stage==='RADIOGRAPHY'?'بازرسی':'تولید'}));
            const notes=[{id:'a',content:'نمونه دوم برای بررسی مجدد به آزمایشگاه تحویل شد.',createdBy:'کنترل کیفیت',createdAt:'2026-12-14T11:25:00'},{id:'b',content:'نتیجه بازرسی پس از جوشکاری ثبت شد.',createdBy:'بازرسی',createdAt:'2026-12-07T09:15:00'}];
            const weld=[{open:false,originStage:'RADIOGRAPHY',originRadiographySubStage:'INTERPRETATION',defectLabels:['تخلخل'],sentBy:'بازرسی',sentAt:'2026-12-05T07:45:00',completedAt:'2026-12-06T14:10:00',completedBy:'جوشکاری'}];
            loadPieceMeltPassports=()=>{};
            renderPieceProfileModal(pieces[0],history,[],notes,sub,tests,[],weld,dates,[]);
        };
        AuthState.user=user;
        document.getElementById('login-screen').classList.add('hidden');
        document.getElementById('app-shell').classList.remove('hidden');
        renderCurrentUser();
        initDashboardReportsMenu();
        setActiveNavButton('dashboard');
        showSection('dashboard-section');
        await loadDashboard();
    });
    await theme('soft-light');
    for (const tab of ['alerts','overview','reports','smart-watch']) {
        await page.evaluate(t=>switchDashboardTab(t),tab);
        await shot(tab);
        if(tab==='alerts'){
            await theme('industrial-blue');await shot('alerts-dark');await theme('soft-light');
        }
    }
    await page.evaluate(async()=>{setActiveNavButton('tracking');showSection('tracking-section');await loadTracking()});
    await shot('tracking');
    await size(1540,1450);
    await page.evaluate(()=>window.openSample());
    const height=await page.locator('#modal-box').evaluate(e=>e.scrollHeight);
    await size(1540,Math.max(1140,Math.min(2100,Math.ceil(height/.94)+32)));
    const ids=await page.evaluate(()=>ThemeManager.list().map(t=>t.id));
    for (const id of ids) {await theme(id);await shot('piece-'+id,false);}
    await theme('soft-light');
    await size(1540,1070);
    await page.locator('[data-limits]').click({timeout:5000});
    await page.locator('#limit-uts').fill('580',{timeout:5000});
    await page.locator('#limit-ys').fill('340');
    await page.locator('#limit-reason').fill('درخواست مشتری برای افزایش استحکام کششی این قطعه');
    await shot('limits',false);
    await page.evaluate(()=>{closeNestedModal();closeModal()});
    await size(1440,1010);
    await page.evaluate(()=>openProfile('preview'));
    await shot('account');
    await size(390,844);
    await page.evaluate(()=>{showSection('tracking-section');setActiveNavButton('tracking');window.openSample()});
    await shot('phone-piece',false);
    await page.evaluate(()=>{document.getElementById('piece-chemistry').scrollIntoView({block:'center'})});
    await shot('phone-quality',false);
    await page.evaluate(()=>{closeModal();showSection('dashboard-section');setActiveNavButton('dashboard');switchDashboardTab('alerts')});
    await shot('phone-alerts');
    await page.close();
};
