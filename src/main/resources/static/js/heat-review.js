const HeatReview = (() => {
    const kinds = { FIRST:"مرحله اول", SECOND:"مرحله دوم عادی", AGING:"پیرسازی" };
    const states = { CERTAIN:"قطعی", REVIEW:"نیازمند تأیید", CONFLICT:"مغایرت", UNKNOWN:"نامشخص", CONFIRMED:"تأییدشده" };
    const label = kind => kinds[kind] || "تعیین‌نشده";
    const fa = value => value.toLocaleString("fa-IR");
    const el = id => document.getElementById("hr-"+id);
    const option = ([key,text]) => `<option value="${key}">${text}</option>`;
    const choice = (row,kind) => ({id:row.id,snapshot:row.snapshot,kind});

    async function apply(choices,automatic,reason,button) {
        button.disabled=true;
        try {
            const count=await HeatTreatmentAPI.classify({choices,automatic,reason});
            showToast(`نوع ${fa(count)} محموله ذخیره شد`);
            await open();
        } catch(e) {
            showToast(e.message,"error");
        } finally { button.disabled=false; }
    }

    async function inspect(row,back) {
        try {
            const b=await OperationAPI.batch(row.id);
            openModal("بررسی محموله "+b.batchCode,`
              <div class="heat-review">
                <p>${heatCycleSummary(b)}</p>
                <p>وضعیت فعلی «${label(row.current)}» · ${states[row.status]} · پیشنهاد «${label(row.suggestion)}»</p>
                <div class="hr-scroll"><table class="data-table"><thead><tr>
                    <th>قطعه</th><th>نوشته اولیه</th><th>تجویز</th><th>تست کشش</th>
                </tr></thead><tbody>${b.pieces.map(p=>`<tr>
                    <td>${escapeHtml(pieceRefLabel(p))} · ${escapeHtml(p.pieceName||"")}</td>
                    <td>${escapeHtml(p.treatmentStage||"—")}</td>
                    <td>${escapeHtml(p.prescription||"—")}</td>
                    <td>${p.tensileTestIndex==null?"—":fa(p.tensileTestIndex)}</td>
                </tr>`).join("")}</tbody></table></div>
                <p>انتخاب شما برای تمام قطعات این محموله در هر دو گزارش اعمال می‌شود. متن اصلی و ارتباط با تست‌ها حفظ می‌شود.</p>
                <form id="hr-edit">
                  <div class="form-group"><label for="hr-kind">نوع نهایی محموله</label>
                    <select id="hr-kind" required><option value="">انتخاب کنید</option>${Object.entries(kinds).map(option).join("")}</select></div>
                  <div class="form-group"><label for="hr-reason">دلیل تصمیم</label><textarea id="hr-reason" maxlength="2000" required></textarea></div>
                  <div class="hr-actions"><button class="btn btn-primary">ذخیره برای تمام قطعات</button>
                    <button class="btn btn-secondary" type="button" id="hr-back">بازگشت</button></div>
                </form>
              </div>`,{size:"lg"});
            el("back").onclick=back;
            el("kind").value=row.current||row.suggestion||"";
            el("edit").onsubmit=e=>{
                e.preventDefault();
                const reason=el("reason").value.trim(),kind=el("kind").value;
                if(!reason || kind===row.current) return showToast("نوع جدید و دلیل تصمیم را وارد کنید","error");
                apply([choice(row,kind)],false,reason,e.submitter);
            };
        } catch(e) { showToast(e.message,"error"); }
    }

    async function open(filter="PENDING",search="",page=0) {
        if(!isManager())return;
        let rows;
        try { rows=await HeatTreatmentAPI.review(); }
        catch(e) { showToast(e.message,"error"); return; }
        const certain=rows.filter(r=>r.status==="CERTAIN");
        const counts=Object.entries(kinds).map(([kind,title])=>[title,certain.filter(r=>r.suggestion===kind).length]);
        const pending=rows.filter(r=>!r.current).length;
        const filters={PENDING:"در انتظار تصمیم",...states,ALL:"همه محموله‌ها"};
        openModal("سامان‌دهی کوره‌های قدیمی",`
          <div class="heat-review">
            <div class="hr-actions"><strong>${fa(pending)} محموله در انتظار تصمیم از ${fa(rows.length)} محموله</strong>
              <button id="hr-archive" class="btn btn-secondary btn-sm">بازگشت به آرشیو</button></div>
            <p>پیشنهادهای قطعی بر اساس سوابق همه قطعات محموله</p>
            <div class="hr-stats">${counts.map(([title,count])=>`<div>${title}<strong>${fa(count)}</strong></div>`).join("")}</div>
            <div class="hr-actions"><button id="hr-all" class="btn btn-primary" ${certain.length?"":"disabled"}>تأیید همه موارد قطعی (${fa(certain.length)})</button>
              <button id="hr-refresh" class="btn btn-secondary">تازه‌سازی</button></div>
            <p>موارد ناقص، مغایر یا نامشخص فقط با بررسی جداگانه ثبت می‌شوند.</p>
            <div class="hr-actions"><select aria-label="وضعیت بررسی" id="hr-filter">${Object.entries(filters).map(([key,title])=>option([key,title+" ("+fa(key==="ALL"?rows.length:key==="PENDING"?pending:rows.filter(r=>r.status===key).length)+")"])).join("")}</select>
              <input aria-label="جست‌وجوی کد محموله" id="hr-search" placeholder="جست‌وجوی کد محموله"></div>
            <div id="hr-list" class="hr-scroll"></div>
            <div class="hr-actions"><button class="btn btn-secondary" id="hr-prev">قبلی</button>
              <span id="hr-page"></span><button class="btn btn-secondary" id="hr-next">بعدی</button></div>
          </div>`,{size:"lg"});
        el("filter").value=filter;
        el("search").value=search;
        const refresh=()=>open(filter,search,page);
        el("refresh").onclick=refresh;
        el("archive").onclick=()=>openHeatBatchArchive();
        el("all").onclick=e=>{
            if(confirm(`تمام ${fa(certain.length)} محموله قطعی، حتی خارج از فیلتر و صفحه فعلی، تأیید شوند؟`))
                apply(certain.map(r=>choice(r,r.suggestion)),true,"تأیید گروهی پیشنهادهای قطعی",e.currentTarget);
        };
        function render() {
            const result=rows.filter(r=>(filter==="ALL" || (filter==="PENDING"?!r.current:filter===r.status))
                && r.code.toLowerCase().includes(search.toLowerCase()));
            const pages=Math.max(1,Math.ceil(result.length/25));
            page=Math.max(0,Math.min(pages-1,page));
            const shown=result.slice(page*25,page*25+25);
            el("list").innerHTML=shown.length?`<table class="data-table"><thead><tr>
              <th>محموله</th><th>تاریخ</th><th>قطعات</th><th>وضعیت</th><th>نوع فعلی یا پیشنهادی</th><th></th>
              </tr></thead><tbody>${shown.map((r,i)=>`<tr>
               <td>${escapeHtml(r.code)}</td><td>${escapeHtml(formatDate(r.date))}</td><td>${fa(r.pieces)}</td>
               <td class="hr-${r.status}">${states[r.status]}</td><td>${label(r.current||r.suggestion)}</td>
               <td><button class="btn btn-secondary btn-sm" data-review="${i}">${r.current?"اصلاح":"بررسی"}</button></td></tr>`).join("")}</tbody></table>`:"<p>محموله‌ای با این مشخصات پیدا نشد.</p>";
            el("list").querySelectorAll("[data-review]").forEach(b=>b.onclick=()=>inspect(shown[Number(b.dataset.review)],refresh));
            el("prev").disabled=page===0;
            el("next").disabled=page+1>=pages;
            el("page").textContent=`صفحه ${fa(page+1)} از ${fa(pages)}`;
        }
        el("prev").onclick=()=>{page--;render();};
        el("next").onclick=()=>{page++;render();};
        el("filter").onchange=e=>{filter=e.target.value;page=0;render();};
        el("search").oninput=e=>{search=e.target.value.trim();page=0;render();};
        render();
    }
    return {open,label};
})();
