(() => {
  const $ = (id) => document.getElementById(id);
  const auth = () => window.ClassroomAdminAuth;
  const db = () => window.classroomSupabase;
  const FILES = "class_files", KNOWLEDGE = "classroom_knowledge", FEEDBACK = "message_feedback";
  let allFiles = [], allKnowledge = [], allFeedback = [], allVisitors = [];
  let feedbackFilter = "all";
  const categories = {homework:"تکالیف",exam:"امتحانات",schedule:"برنامه هفتگی",announcement:"اطلاعیه‌ها",holiday:"تعطیلات",resource:"منابع درسی",general:"عمومی"};
  function toast(message, error=false) {
    document.querySelector(".toast")?.remove();
    const el=document.createElement("div"); el.className=`toast${error?" error":""}`; el.textContent=message;
    document.body.appendChild(el); setTimeout(()=>el.remove(),3500);
  }
  function escapeHTML(v="") { return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  function safeUrl(value) {
    try { const u=new URL(value); return ["http:","https:"].includes(u.protocol) ? u.href : ""; } catch { return ""; }
  }
  function fileIcon(name="") {
    const ext=(name.split(".").pop()||"").toLowerCase();
    const icons={pdf:"fa-file-pdf",doc:"fa-file-word",docx:"fa-file-word",xls:"fa-file-excel",xlsx:"fa-file-excel",ppt:"fa-file-powerpoint",pptx:"fa-file-powerpoint",zip:"fa-file-zipper",rar:"fa-file-zipper",jpg:"fa-file-image",jpeg:"fa-file-image",png:"fa-file-image",webp:"fa-file-image",mp3:"fa-file-audio",mp4:"fa-file-video",txt:"fa-file-lines"};
    return icons[ext]||"fa-file";
  }
  function formatDate(v) { try{return new Intl.DateTimeFormat("fa-IR",{dateStyle:"medium"}).format(new Date(v));}catch{return "";} }
  function showApp() {
    $("loginScreen").classList.add("hidden"); $("adminShell").classList.remove("hidden");
    loadFiles(); loadKnowledge(); loadFeedback(); loadMaintenance(); loadVisitors();
  }
  function showLogin() { $("adminShell").classList.add("hidden"); $("loginScreen").classList.remove("hidden"); }
  function setLoginMessage(message,error=true) { const e=$("loginMessage");e.textContent=message;e.style.color=error?"var(--danger)":"var(--green)"; }
  function openView(name) {
    document.querySelectorAll(".nav-item[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===name));
    document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id===`${name}View`));
    $("pageTitle").textContent=({dashboard:"داشبورد",files:"مدیریت فایل‌ها",knowledge:"پایگاه دانش",feedback:"بازخورد کاربران",visitors:"مدیریت بازدیدکنندگان"})[name]||"داشبورد";
    if(name==="files") loadFiles(); if(name==="knowledge") loadKnowledge(); if(name==="feedback") loadFeedback(); if(name==="visitors") loadVisitors();
  }
  function renderFiles() {
    const q=$("fileSearch").value.trim().toLocaleLowerCase();
    const rows=allFiles.filter(f=>`${f.subject||""} ${f.file_name||""} ${f.direct_url||""}`.toLocaleLowerCase().includes(q));
    $("filesTotal").textContent=`${rows.length} فایل`; $("fileNavCount").textContent=allFiles.length; $("statFiles").textContent=allFiles.length;
    $("adminFilesList").innerHTML=rows.length?rows.map(f=>`
      <article class="admin-file" data-id="${escapeHTML(f.id)}">
        <div class="file-icon"><i class="fa-solid ${fileIcon(f.file_name)}"></i></div>
        <div class="file-meta"><strong>${escapeHTML(f.subject)}</strong><span>${escapeHTML(f.file_name)}</span><a href="${escapeHTML(f.direct_url||f.file_url||"")}" target="_blank" rel="noopener noreferrer">مشاهده لینک مستقیم</a></div>
        <time class="file-date">${formatDate(f.created_at)}</time>
        <div class="file-actions"><button type="button" class="edit-file" data-id="${escapeHTML(f.id)}" title="ویرایش"><i class="fa-solid fa-pen"></i></button><button type="button" class="delete-file" data-id="${escapeHTML(f.id)}" title="حذف"><i class="fa-regular fa-trash-can"></i></button></div>
      </article>`).join(""):`<div class="empty-state"><i class="fa-regular fa-folder-open"></i>${q?"موردی پیدا نشد.":"هنوز لینکی ثبت نشده است."}</div>`;
  }
  async function loadFiles() {
    $("adminFilesList").innerHTML='<div class="loading-state">در حال دریافت لینک‌ها...</div>';
    const {data,error}=await db().from(FILES).select("id,subject,file_name,file_path,file_url,direct_url,is_active,created_at").order("created_at",{ascending:false});
    if(error){console.error(error);$("adminFilesList").innerHTML='<div class="empty-state">دریافت فایل‌ها ناموفق بود. فایل SQL راه‌اندازی را اجرا کن.</div>';return;}
    allFiles=data||[];renderFiles();
  }
  function categoryName(row) { return categories[row.category] || row.category_label || row.category || "عمومی"; }
  function renderKnowledge() {
    const q=$("knowledgeSearch").value.trim().toLocaleLowerCase();
    const rows=allKnowledge.filter(k=>`${k.title} ${k.content} ${categoryName(k)}`.toLocaleLowerCase().includes(q));
    $("knowledgeTotal").textContent=`${rows.length} مطلب`; $("knowledgeNavCount").textContent=allKnowledge.length; $("statKnowledge").textContent=allKnowledge.length;
    $("knowledgeList").innerHTML=rows.length?rows.map(k=>`
      <article class="knowledge-card">
        <div class="knowledge-card-top"><span class="knowledge-category">${escapeHTML(categoryName(k))}</span><time>${formatDate(k.updated_at||k.created_at)}</time></div>
        <h3>${escapeHTML(k.title)}</h3><p>${escapeHTML(k.content).replace(/\n/g,"<br>")}</p>
        <div class="knowledge-actions"><span class="knowledge-state ${k.is_active?"active":""}">${k.is_active?"در دسترس دستیار":"غیرفعال"}</span><button class="toggle-knowledge" data-id="${escapeHTML(k.id)}">${k.is_active?"غیرفعال‌کردن":"فعال‌کردن"}</button><button class="edit-knowledge" data-id="${escapeHTML(k.id)}"><i class="fa-solid fa-pen"></i> ویرایش</button><button class="delete-knowledge danger" data-id="${escapeHTML(k.id)}"><i class="fa-regular fa-trash-can"></i> حذف</button></div>
      </article>`).join(""):`<div class="empty-state"><i class="fa-solid fa-database"></i>${q?"مطلبی پیدا نشد.":"پایگاه دانش هنوز خالی است."}</div>`;
  }
  async function loadKnowledge() {
    $("knowledgeList").innerHTML='<div class="loading-state">در حال دریافت مطالب...</div>';
    const {data,error}=await db().from(KNOWLEDGE).select("*").order("updated_at",{ascending:false});
    if(error){console.error(error);$("knowledgeList").innerHTML='<div class="empty-state">دریافت پایگاه دانش ناموفق بود. فایل SQL راه‌اندازی را اجرا کن.</div>';return;}
    allKnowledge=data||[];renderKnowledge();
  }
  function renderFeedback() {
    const q=$("feedbackSearch").value.trim().toLocaleLowerCase();
    const rows=allFeedback.filter(item=>{
      const matchesFilter=feedbackFilter==="all"||item.reaction===feedbackFilter;
      const haystack=`${item.visitor_name||""} ${item.message_content||""} ${item.message_type||""}`.toLocaleLowerCase();
      return matchesFilter&&haystack.includes(q);
    });
    $("feedbackTotal").textContent=`${rows.length} بازخورد`;
    $("feedbackNavCount").textContent=allFeedback.length;
    $("statFeedback").textContent=allFeedback.length;
    $("feedbackList").innerHTML=rows.length?rows.map(item=>`
      <article class="feedback-card ${item.reaction==="like"?"is-like":"is-dislike"}">
        <div class="feedback-card-head"><span class="feedback-reaction"><i class="fa-regular ${item.reaction==="like"?"fa-thumbs-up":"fa-thumbs-down"}"></i>${item.reaction==="like"?"لایک":"دیس‌لایک"}</span><time>${formatDate(item.created_at)}</time></div>
        <div class="feedback-user"><strong>${escapeHTML(item.visitor_name||"دانش‌آموز")}</strong><span>${item.message_type==="user"?"پیام کاربر":"پاسخ دستیار"}</span></div>
        <p>${escapeHTML(item.message_content||"متن پیام در دسترس نیست").replace(/\n/g,"<br>")}</p>
        <small class="feedback-id">شناسه پیام: ${escapeHTML(item.message_id||"")}</small>
      </article>`).join(""):`<div class="empty-state"><i class="fa-regular fa-comments"></i>${q||feedbackFilter!=="all"?"بازخوردی با این مشخصات پیدا نشد.":"هنوز بازخوردی ثبت نشده است."}</div>`;
  }
  async function loadFeedback() {
    if(!$("feedbackList")) return;
    $("feedbackList").innerHTML='<div class="loading-state">در حال دریافت بازخوردها...</div>';
    const {data,error}=await db().from(FEEDBACK).select("id,message_id,visitor_id,visitor_name,message_type,message_content,reaction,created_at").order("created_at",{ascending:false}).limit(300);
    if(error){console.error(error);$("feedbackList").innerHTML='<div class="empty-state">دریافت بازخوردها ناموفق بود. فایل MESSAGE-FEEDBACK-SETUP.sql را در Supabase اجرا کن.</div>';return;}
    allFeedback=data||[];renderFeedback();
  }
  function resetFileForm() { $("fileForm").reset();$("fileId").value="";$("fileFormTitle").textContent="ثبت فایل جدید"; }
  function resetKnowledgeForm() { $("knowledgeForm").reset();$("knowledgeId").value="";$("knowledgeFormTitle").textContent="ثبت مطلب جدید";$("customCategoryWrap").classList.add("hidden"); }
  $("loginForm").addEventListener("submit",async e=>{
    e.preventDefault();const b=$("loginForm").querySelector("button[type=submit]");b.disabled=true;b.querySelector("span").textContent="در حال بررسی...";setLoginMessage("");
    try {await auth().signIn($("adminUsername").value,$("adminPassword").value);if(!await auth().verifyAdmin()){await auth().signOut();throw Error("این حساب دسترسی مدیر ندارد.");}$("adminPassword").value="";showApp();}
    catch(err){setLoginMessage(err.message||"ورود انجام نشد.");}finally{b.disabled=false;b.querySelector("span").textContent="ورود به پنل";}
  });
  $("togglePassword").addEventListener("click",()=>{const i=$("adminPassword");i.type=i.type==="password"?"text":"password";});
  $("logoutButton").addEventListener("click",async()=>{try{await auth().signOut();showLogin();toast("از حساب مدیر خارج شدی.");}catch(e){toast(e.message,true);}});
  document.querySelectorAll(".nav-item[data-view], [data-open-view]").forEach(b=>b.addEventListener("click",()=>openView(b.dataset.view||b.dataset.openView)));
  $("showFileForm").addEventListener("click",()=>{$("fileForm").classList.remove("hidden");$("fileSubject").focus();});
  $("closeFileForm").addEventListener("click",()=>{$("fileForm").classList.add("hidden");resetFileForm();});
  $("fileSearch").addEventListener("input",renderFiles);
  $("fileForm").addEventListener("submit",async e=>{
    e.preventDefault();const id=$("fileId").value,subject=$("fileSubject").value.trim(),file_name=$("fileName").value.trim(),direct_url=safeUrl($("fileUrl").value.trim());
    if(!direct_url){toast("لینک معتبر با http یا https وارد کن.",true);return;}
    const b=$("saveFile");b.disabled=true;
    try{
      const values={subject,file_name,direct_url,file_url:direct_url,file_path:"",is_active:true};
      const result=id?await db().from(FILES).update(values).eq("id",id):await db().from(FILES).insert(values);
      if(result.error)throw result.error;
      $("fileForm").classList.add("hidden");resetFileForm();toast(id?"لینک فایل ویرایش شد.":"لینک فایل ثبت شد.");await loadFiles();
    }catch(err){console.error(err);toast(err.message||"ذخیره لینک ناموفق بود.",true);}finally{b.disabled=false;}
  });
  $("adminFilesList").addEventListener("click",async e=>{
    const edit=e.target.closest(".edit-file"),del=e.target.closest(".delete-file");
    if(edit){const f=allFiles.find(x=>x.id===edit.dataset.id);if(!f)return;$("fileId").value=f.id;$("fileSubject").value=f.subject||"";$("fileName").value=f.file_name||"";$("fileUrl").value=f.direct_url||f.file_url||"";$("fileFormTitle").textContent="ویرایش لینک فایل";$("fileForm").classList.remove("hidden");$("fileSubject").focus();}
    if(del){const f=allFiles.find(x=>x.id===del.dataset.id);if(!f||!confirm(`لینک «${f.subject}» حذف شود؟`))return;const {error}=await db().from(FILES).delete().eq("id",f.id);if(error){toast(error.message,true);return;}toast("لینک حذف شد.");loadFiles();}
  });
  $("showKnowledgeForm").addEventListener("click",()=>{$("knowledgeForm").classList.remove("hidden");$("knowledgeTitle").focus();});
  $("closeKnowledgeForm").addEventListener("click",()=>{$("knowledgeForm").classList.add("hidden");resetKnowledgeForm();});
  $("knowledgeSearch").addEventListener("input",renderKnowledge);
  $("knowledgeCategory").addEventListener("change",()=>$("customCategoryWrap").classList.toggle("hidden",$("knowledgeCategory").value!=="custom"));
  $("knowledgeForm").addEventListener("submit",async e=>{
    e.preventDefault();const id=$("knowledgeId").value,category=$("knowledgeCategory").value,category_label=category==="custom"?$("customCategory").value.trim():"";
    if(category==="custom"&&!category_label){toast("نام دسته‌بندی دلخواه را وارد کن.",true);return;}
    const values={title:$("knowledgeTitle").value.trim(),category,category_label,content:$("knowledgeContent").value.trim(),is_active:true,updated_at:new Date().toISOString()};
    const b=$("saveKnowledge");b.disabled=true;
    try{const result=id?await db().from(KNOWLEDGE).update(values).eq("id",id):await db().from(KNOWLEDGE).insert(values);if(result.error)throw result.error;$("knowledgeForm").classList.add("hidden");resetKnowledgeForm();toast(id?"مطلب ویرایش شد.":"مطلب به پایگاه دانش اضافه شد.");await loadKnowledge();}
    catch(err){console.error(err);toast(err.message||"ذخیره مطلب ناموفق بود.",true);}finally{b.disabled=false;}
  });
  $("knowledgeList").addEventListener("click",async e=>{
    const edit=e.target.closest(".edit-knowledge"),del=e.target.closest(".delete-knowledge"),toggle=e.target.closest(".toggle-knowledge");
    if(edit){const k=allKnowledge.find(x=>x.id===edit.dataset.id);if(!k)return;$("knowledgeId").value=k.id;$("knowledgeTitle").value=k.title;$("knowledgeContent").value=k.content;$("knowledgeCategory").value=categories[k.category]?k.category:"custom";$("customCategoryWrap").classList.toggle("hidden",$("knowledgeCategory").value!=="custom");$("customCategory").value=k.category_label||(!categories[k.category]?k.category:"");$("knowledgeFormTitle").textContent="ویرایش مطلب";$("knowledgeForm").classList.remove("hidden");$("knowledgeTitle").focus();}
    if(toggle){const k=allKnowledge.find(x=>x.id===toggle.dataset.id);if(!k)return;const {error}=await db().from(KNOWLEDGE).update({is_active:!k.is_active,updated_at:new Date().toISOString()}).eq("id",k.id);if(error){toast(error.message,true);return;}toast("وضعیت مطلب تغییر کرد.");loadKnowledge();}
    if(del){const k=allKnowledge.find(x=>x.id===del.dataset.id);if(!k||!confirm(`مطلب «${k.title}» حذف شود؟`))return;const {error}=await db().from(KNOWLEDGE).delete().eq("id",k.id);if(error){toast(error.message,true);return;}toast("مطلب حذف شد.");loadKnowledge();}
  });

  function renderVisitors() {
    const q=$("visitorSearch").value.trim().toLocaleLowerCase();
    const rows=allVisitors.filter(v=>`${v.visitor_name||""} ${v.visitor_id||""} ${v.last_ip||""} ${v.browser||""} ${v.operating_system||""} ${v.device_type||""}`.toLocaleLowerCase().includes(q));
    $("visitorsTotal").textContent=`${rows.length} بازدیدکننده`;
    $("visitorNavCount").textContent=allVisitors.length;
    $("visitorList").innerHTML=rows.length?rows.map(v=>`
      <article class="visitor-card ${v.is_suspended?"is-suspended":""}">
        <div class="visitor-card-top"><div><strong>${escapeHTML(v.visitor_name||"بدون نام")}</strong><span class="visitor-state ${v.is_suspended?"suspended":"active"}">${v.is_suspended?"تعلیق‌شده":"فعال"}</span></div><small>${v.is_suspended?"":""}اولین بازدید: ${formatDate(v.first_seen_at)}</small></div>
        <div class="visitor-meta-grid">
          <span><b>شناسه:</b> <code>${escapeHTML(v.visitor_id)}</code></span>
          <span><b>دستگاه:</b> ${escapeHTML(v.device_type||"نامشخص")}</span>
          <span><b>سیستم‌عامل:</b> ${escapeHTML(v.operating_system||"نامشخص")}</span>
          <span><b>مرورگر:</b> ${escapeHTML(v.browser||"نامشخص")}</span>
          <span><b>IP:</b> <code>${escapeHTML(v.last_ip||"ثبت نشده")}</code></span>
          <span><b>تعداد بازدید:</b> ${Number(v.visit_count||1)}</span>
          <span><b>آخرین فعالیت:</b> ${formatDate(v.last_seen_at)}</span>
        </div>
        ${v.is_suspended&&v.suspension_reason?`<p class="visitor-reason">دلیل تعلیق: ${escapeHTML(v.suspension_reason)}</p>`:""}
        <div class="visitor-actions"><button class="${v.is_suspended?"":"danger"} visitor-toggle" data-id="${v.id}" data-suspended="${v.is_suspended}"><i class="fa-solid ${v.is_suspended?"fa-unlock":"fa-ban"}"></i>${v.is_suspended?"رفع تعلیق":"تعلیق بازدیدکننده"}</button></div>
      </article>`).join(""):`<div class="empty-state">بازدیدکننده‌ای با این مشخصات پیدا نشد.</div>`;
  }
  async function loadVisitors() {
    if(!$("visitorList")) return;
    $("visitorList").innerHTML='<div class="loading-state">در حال دریافت بازدیدکنندگان...</div>';
    const {data,error}=await db().from("classroom_visitors").select("*").order("last_seen_at",{ascending:false}).limit(1000);
    if(error){console.error(error);$("visitorList").innerHTML='<div class="empty-state">دریافت اطلاعات ناموفق بود. دسترسی RLS و جدول classroom_visitors را بررسی کن.</div>';return;}
    allVisitors=data||[];renderVisitors();
  }
  $("visitorSearch").addEventListener("input",renderVisitors);
  $("refreshVisitors").addEventListener("click",loadVisitors);
  $("visitorList").addEventListener("click",async e=>{
    const button=e.target.closest(".visitor-toggle");if(!button)return;
    const row=allVisitors.find(v=>String(v.id)===button.dataset.id);if(!row)return;
    const suspend=!row.is_suspended;
    const reason=suspend?prompt("دلیل تعلیق را وارد کن (اختیاری):",""):null;
    if(suspend&&reason===null)return;
    if(!confirm(suspend?`دسترسی «${row.visitor_name}» تعلیق شود؟`:`تعلیق «${row.visitor_name}» برداشته شود؟`))return;
    const values=suspend?{is_suspended:true,suspension_reason:(reason||"").trim()||null,suspended_at:new Date().toISOString(),updated_at:new Date().toISOString()}:{is_suspended:false,suspension_reason:null,suspended_at:null,updated_at:new Date().toISOString()};
    const {error}=await db().from("classroom_visitors").update(values).eq("id",row.id);
    if(error){toast(error.message||"تغییر وضعیت انجام نشد.",true);return;}
    toast(suspend?"بازدیدکننده تعلیق شد.":"دسترسی بازدیدکننده فعال شد.");await loadVisitors();
  });

  async function loadMaintenance() {
    const state = $("maintenanceState");
    try {
      const {data,error}=await db().from("site_settings").select("maintenance_enabled,maintenance_message").eq("id",1).single();
      if(error) throw error;
      $("maintenanceToggle").checked=!!data.maintenance_enabled;
      $("maintenanceMessage").value=data.maintenance_message||"برای بهبود خدمات، دسترسی به سایت موقتاً محدود شده است.";
      state.textContent=data.maintenance_enabled?"فعال":"غیرفعال";
      state.classList.toggle("is-active",!!data.maintenance_enabled);
    } catch(err) { console.error(err); state.textContent="نیازمند اجرای SQL"; toast("برای فعال‌سازی حالت تعمیر، فایل MAINTENANCE-SETUP.sql را در Supabase اجرا کن.",true); }
  }
  $("saveMaintenance").addEventListener("click",async()=>{
    const button=$("saveMaintenance"); button.disabled=true;
    try {
      const values={id:1,maintenance_enabled:$("maintenanceToggle").checked,maintenance_message:$("maintenanceMessage").value.trim()||"سایت موقتاً در دسترس نیست.",updated_at:new Date().toISOString()};
      const {error}=await db().from("site_settings").upsert(values,{onConflict:"id"});
      if(error) throw error;
      toast(values.maintenance_enabled?"حالت تعمیر فعال شد.":"حالت تعمیر غیرفعال شد.");
      await loadMaintenance();
    } catch(err) { console.error(err); toast(err.message||"ذخیره وضعیت تعمیر ناموفق بود.",true); }
    finally { button.disabled=false; }
  });
  $("feedbackSearch").addEventListener("input",renderFeedback);
  document.querySelectorAll("[data-feedback-filter]").forEach(button=>button.addEventListener("click",()=>{
    feedbackFilter=button.dataset.feedbackFilter;
    document.querySelectorAll("[data-feedback-filter]").forEach(item=>item.classList.toggle("active",item===button));
    renderFeedback();
  }));
  (async()=>{try{const session=await auth().getSession();if(session&&await auth().verifyAdmin())showApp();else if(session)await auth().signOut();}catch(e){console.error(e);}})();
})();
