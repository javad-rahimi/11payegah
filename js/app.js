// ELEMENTS

const input = document.getElementById("messageInput");
const sendButton = document.getElementById("sendButton");

const messages = document.getElementById("messages");

const popup = document.getElementById("commandPopup");
const commandList = document.getElementById("commandList");

const themeToggle = document.getElementById("themeToggle");

const nameGate = document.getElementById("nameGate");
const visitorNameInput = document.getElementById("visitorName");

const startChatButton = document.getElementById("startChat");

const chatArea = document.querySelector(".chat-area");

const headerMore = document.getElementById("headerMore");
const contactPopup = document.getElementById("contactPopup");


// VISITOR

// randomUUID is unavailable on some non-secure origins and older browsers.
// Keep the visitor flow working there as well.
function createLocalId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
        return window.crypto.randomUUID();
    }
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
        const bytes = new Uint8Array(16);
        window.crypto.getRandomValues(bytes);
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0"));
        return `${hex.slice(0,4).join("")}-${hex.slice(4,6).join("")}-${hex.slice(6,8).join("")}-${hex.slice(8,10).join("")}-${hex.slice(10).join("")}`;
    }
    return `visitor-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}


let visitorName = localStorage.getItem("classroom_name");
let visitorId = localStorage.getItem("classroom_visitor_id");
let chatHistory = [];
let isSending = false;
let quotaTimer = null;
let quotaLockedUntil = Number(localStorage.getItem("classroom_quota_locked_until") || 0);



function initializeVisitor() {

    if (!visitorId) {

        visitorId = createLocalId();

        localStorage.setItem("classroom_visitor_id", visitorId);

    }

    if (visitorName) {

        nameGate.classList.add("hidden");

        updateUserInfo();

    } else {

        nameGate.classList.remove("hidden");

    }

}


function updateUserInfo() {

    document.getElementById("welcomeName").textContent = visitorName;

    document.getElementById("sidebarUserName").textContent = visitorName;

    document.getElementById("userAvatar").textContent =
        visitorName.charAt(0);

}


function startVisitorSession() {
    const name = visitorNameInput.value.trim();

    if (name.length < 2) {
        visitorNameInput.focus();
        visitorNameInput.setCustomValidity("لطفاً نامت را حداقل با دو حرف وارد کن.");
        visitorNameInput.reportValidity();
        return;
    }

    visitorNameInput.setCustomValidity("");
    const originalButtonHTML = startChatButton.innerHTML;
    startChatButton.disabled = true;
    startChatButton.setAttribute("aria-busy", "true");
    startChatButton.innerHTML = 'در حال ورود... <i class="fa-solid fa-circle-notch fa-spin"></i>';

    try {
        visitorName = name;
        localStorage.setItem("classroom_name", visitorName);
        if (!visitorId) {
            visitorId = createLocalId();
            localStorage.setItem("classroom_visitor_id", visitorId);
        }

        updateUserInfo();
        nameGate.classList.add("hidden");

    } catch (error) {
        console.error("Visitor start error:", error);
        nameGate.classList.remove("hidden");
        showFeedbackToast("شروع گفتگو انجام نشد. صفحه را یک‌بار تازه‌سازی کن.", true);
    } finally {
        startChatButton.disabled = false;
        startChatButton.removeAttribute("aria-busy");
        startChatButton.innerHTML = originalButtonHTML;
    }
}


startChatButton.addEventListener("click", startVisitorSession);

visitorNameInput.addEventListener("keydown", event => {

    if (event.key === "Enter") {
        startVisitorSession();
    }

});


// MESSAGES

function addMessage(text, type) {
    const message = document.createElement("div");
    message.className = `message ${type}`;
    message.dataset.messageId = createLocalId();
    message.dataset.messageType = type;
    message.dataset.messageContent = String(text || "");

    // Show a single animated dot while the assistant is preparing its reply.
    if (type === "bot" && text === "در حال بررسی اطلاعات کلاس...") {
        message.classList.add("typing-only");
        const indicator = document.createElement("span");
        indicator.className = "typing-indicator";
        indicator.setAttribute("role", "status");
        indicator.setAttribute("aria-label", "در حال دریافت پاسخ");
        message.appendChild(indicator);
    } else {
        message.textContent = text;
    }

    const feedback = document.createElement("div");
    feedback.className = "message-feedback";
    feedback.innerHTML = `
      <button type="button" class="feedback-choice" data-reaction="like" aria-label="پسندیدم" title="پسندیدم"><i class="fa-regular fa-thumbs-up"></i></button>
      <button type="button" class="feedback-choice" data-reaction="dislike" aria-label="نپسندیدم" title="نپسندیدم"><i class="fa-regular fa-thumbs-down"></i></button>
      <span class="feedback-thanks" aria-live="polite"></span>`;
    if (type === "bot" && text === "در حال بررسی اطلاعات کلاس...") feedback.classList.add("feedback-pending");
    message.appendChild(feedback);
    const previousVote = getSavedFeedback()[message.dataset.messageId];
    if (previousVote) {
        feedback.querySelectorAll(".feedback-choice").forEach(choice => { choice.disabled = true; if (choice.dataset.reaction === previousVote) choice.classList.add("selected"); });
        feedback.querySelector(".feedback-thanks").textContent = "از بازخوردتان سپاسگزاریم!";
    }
    messages.appendChild(message);
    messages.scrollTop = messages.scrollHeight;
    return message;
}


// MESSAGE FEEDBACK
const feedbackConfig = window.CLASSROOM_CONFIG || {};
const feedbackStorageKey = "classroom_message_feedback_v1";
function getSavedFeedback() {
    try { return JSON.parse(localStorage.getItem(feedbackStorageKey) || "{}"); } catch { return {}; }
}
function showFeedbackToast(message, error = false) {
    document.querySelector(".feedback-toast")?.remove();
    const toast = document.createElement("div"); toast.className = `feedback-toast${error ? " error" : ""}`; toast.textContent = message;
    document.body.appendChild(toast); setTimeout(() => toast.remove(), 3000);
}
messages.addEventListener("click", async event => {
    const button = event.target.closest(".feedback-choice");
    if (!button || button.disabled) return;
    const message = button.closest(".message");
    if (!message || message.querySelector(".message-feedback")?.classList.contains("feedback-pending")) return;
    const messageId = message.dataset.messageId;
    const reaction = button.dataset.reaction;
    const saved = getSavedFeedback();
    if (saved[messageId]) return;
    button.disabled = true;
    try {
        const base = (feedbackConfig.supabaseUrl || "").replace(/\/$/, "");
        if (!base || !feedbackConfig.publishableKey || !visitorId) throw new Error("تنظیمات بازخورد کامل نیست.");
        const response = await fetch(`${base}/rest/v1/message_feedback`, {
            method: "POST",
            headers: {
                apikey: feedbackConfig.publishableKey,
                Authorization: `Bearer ${feedbackConfig.publishableKey}`,
                "Content-Type": "application/json",
                Prefer: "return=minimal"
            },
            body: JSON.stringify({
                message_id: messageId,
                visitor_id: visitorId,
                visitor_name: visitorName || "دانش‌آموز",
                message_type: message.dataset.messageType || "bot",
                message_content: String(message.dataset.messageContent || message.innerText || "").slice(0, 6000),
                reaction
            })
        });
        if (!response.ok) {
            const detail = await response.text();
            throw new Error(detail || `HTTP ${response.status}`);
        }
        saved[messageId] = reaction;
        localStorage.setItem(feedbackStorageKey, JSON.stringify(saved));
        const feedback = message.querySelector(".message-feedback");
        feedback.querySelectorAll(".feedback-choice").forEach(choice => {
            choice.disabled = true;
            if (choice.dataset.reaction === reaction) choice.classList.add("selected");
        });
        feedback.querySelector(".feedback-thanks").textContent = "از بازخوردتان سپاسگزاریم!";
        showFeedbackToast("از بازخوردتان سپاسگزاریم! 💙");
    } catch (error) {
        console.error("Message feedback error:", error);
        button.disabled = false;
        showFeedbackToast("ثبت بازخورد انجام نشد. دوباره تلاش کن.", true);
    }
});

// SMART MESSAGE PRESENTATION
// Short conversational replies stay plain. Longer or explicitly structured
// answers are rendered as sanitized Markdown.
function renderAssistantMessage(element, content) {
    const value = String(content || "").trim();
    const feedbackControls = element.querySelector(".message-feedback");
    element.classList.remove("typing-only");
    element.dataset.messageContent = value;
    feedbackControls?.classList.remove("feedback-pending");

    const hasStructure =
        /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s)/m.test(value) ||
        /\|[^\n]+\|/.test(value) ||
        /```[\s\S]*?```/.test(value) ||
        /!\[[^\]]*\]\(https?:\/\//i.test(value) ||
        /\[[^\]]+\]\(https?:\/\//i.test(value) ||
        /https?:\/\/\S+\.(?:pdf|docx?|xlsx?|pptx?|csv|zip|rar|7z|txt|rtf|apk)(?:[?#].*)?/i.test(value);

    const shouldFormat = value.length >= 220 || hasStructure;

    element.classList.remove("rich-message");

    if (!shouldFormat || !window.marked || !window.DOMPurify) {
        element.textContent = value;
        if (feedbackControls) element.appendChild(feedbackControls);
        return;
    }

    const rawHtml = window.marked.parse(value, {
        gfm: true,
        breaks: true
    });

    element.innerHTML = window.DOMPurify.sanitize(rawHtml, {
        USE_PROFILES: { html: true },
        ADD_ATTR: ["target", "rel"]
    });

    element.querySelectorAll("a").forEach(link => {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.referrerPolicy = "no-referrer";
    });

    const imagePattern = /\.(?:png|jpe?g|gif|webp|avif|svg)(?:[?#].*)?$/i;
    const videoPattern = /\.(?:mp4|webm|ogg|mov|m4v)(?:[?#].*)?$/i;
    const fileTypes = {
      pdf:["fa-file-pdf","PDF"], doc:["fa-file-word","Word"], docx:["fa-file-word","Word"],
      xls:["fa-file-excel","Excel"], xlsx:["fa-file-excel","Excel"], csv:["fa-file-csv","CSV"],
      ppt:["fa-file-powerpoint","PowerPoint"], pptx:["fa-file-powerpoint","PowerPoint"],
      zip:["fa-file-zipper","ZIP"], rar:["fa-file-zipper","RAR"], "7z":["fa-file-zipper","7Z"],
      txt:["fa-file-lines","متن"], rtf:["fa-file-lines","RTF"], apk:["fa-brands fa-android","APK"],
      mp3:["fa-file-audio","صوت"], wav:["fa-file-audio","صوت"]
    };
    function makeFileCard(url, label, ext, filename) {
      const meta = fileTypes[ext] || ["fa-file-arrow-down","فایل"];
      const card = document.createElement("article");
      card.className = "assistant-file-card";
      const icon = document.createElement("span"); icon.className = `assistant-file-icon file-${ext}`;
      const iconEl = document.createElement("i"); iconEl.className = meta[0].includes("fa-brands") ? meta[0] : `fa-solid ${meta[0]}`; icon.appendChild(iconEl);
      const info = document.createElement("div"); info.className = "assistant-file-info";
      const title = document.createElement("strong"); title.textContent = label || filename;
      const detail = document.createElement("small"); detail.textContent = `${meta[1]} · ${filename}`;
      info.append(title, detail);
      const actions = document.createElement("div"); actions.className = "assistant-file-actions";
      const open = document.createElement("a"); open.href = url; open.target = "_blank"; open.rel = "noopener noreferrer"; open.textContent = "باز کردن";
      const download = document.createElement("a"); download.href = url; download.setAttribute("download", filename); download.target = "_blank"; download.rel = "noopener noreferrer"; download.innerHTML = '<i class="fa-solid fa-download"></i> دانلود';
      actions.append(open, download); card.append(icon, info, actions); return card;
    }

    function getVideoInfo(rawUrl) {
        try {
            const url = new URL(rawUrl);
            const host = url.hostname.replace(/^www\./, "").toLowerCase();

            if (host === "youtu.be") {
                const id = url.pathname.split("/").filter(Boolean)[0];
                return id ? { type: "youtube", id, watch: `https://www.youtube.com/watch?v=${id}` } : null;
            }

            if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
                let id = url.searchParams.get("v");
                if (!id && /^\/(?:embed|shorts)\/[^/]+/.test(url.pathname)) {
                    id = url.pathname.split("/")[2];
                }
                return id ? { type: "youtube", id, watch: `https://www.youtube.com/watch?v=${id}` } : null;
            }

            if (host === "vimeo.com" || host === "player.vimeo.com") {
                const match = url.pathname.match(/(?:video\/)?(\d+)/);
                return match ? { type: "vimeo", id: match[1], watch: `https://vimeo.com/${match[1]}` } : null;
            }

            if (videoPattern.test(url.href)) return { type: "file", src: url.href };
            return null;
        } catch {
            return null;
        }
    }

    function makeMediaCard(info, label) {
        const card = document.createElement("div");
        card.className = "assistant-media-card";

        if (info.type === "file") {
            const video = document.createElement("video");
            video.src = info.src;
            video.controls = true;
            video.preload = "metadata";
            video.playsInline = true;
            video.setAttribute("aria-label", label || "ویدیوی آموزشی");
            card.appendChild(video);
        } else {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "assistant-video-preview";

            if (info.type === "youtube") {
                const thumbnail = document.createElement("img");
                thumbnail.src = `https://i.ytimg.com/vi/${encodeURIComponent(info.id)}/hqdefault.jpg`;
                thumbnail.alt = label || "پیش‌نمایش ویدیو";
                thumbnail.loading = "lazy";
                thumbnail.referrerPolicy = "no-referrer";
                button.appendChild(thumbnail);
            } else {
                const placeholder = document.createElement("span");
                placeholder.className = "assistant-video-placeholder";
                placeholder.textContent = "Vimeo";
                button.appendChild(placeholder);
            }

            const play = document.createElement("span");
            play.className = "assistant-play-icon";
            play.textContent = "▶";
            button.appendChild(play);

            const caption = document.createElement("span");
            caption.className = "assistant-media-caption";
            caption.textContent = label || "پخش ویدیوی آموزشی";
            card.append(button, caption);

            button.addEventListener("click", () => {
                const frame = document.createElement("iframe");
                frame.className = "assistant-video-frame";
                frame.title = label || "ویدیوی آموزشی";
                frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
                frame.allowFullscreen = true;
                frame.referrerPolicy = "strict-origin-when-cross-origin";
                frame.src = info.type === "youtube"
                    ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(info.id)}?autoplay=1`
                    : `https://player.vimeo.com/video/${encodeURIComponent(info.id)}?autoplay=1`;
                card.replaceChildren(frame);
            });
        }

        return card;
    }

    // Convert trusted, explicitly linked media URLs into controlled previews.
    element.querySelectorAll("a").forEach(link => {
        const href = link.getAttribute("href") || "";
        let parsed;
        try { parsed = new URL(href, window.location.href); } catch { return; }
        if (!["http:", "https:"].includes(parsed.protocol)) return;

        const label = (link.textContent || "").trim();
        const pathname = parsed.pathname || "";
        const extension = (pathname.split(".").pop() || "").toLowerCase();
        let filename = pathname.split("/").pop() || "download";
        try { filename = decodeURIComponent(filename); } catch {}
        if (fileTypes[extension] || /\.(?:pdf|docx?|xlsx?|pptx?|csv|zip|rar|7z|txt|rtf|apk|mp3|wav)$/i.test(pathname)) {
            link.replaceWith(makeFileCard(parsed.href, label && !/^https?:/i.test(label) ? label : "", extension, filename));
            return;
        }
        const paragraph = link.closest("p, li, blockquote") || link.parentElement;
        const surroundingText = (paragraph?.textContent || "")
            .replace(link.textContent || "", "")
            .replace(parsed.href, "")
            .replace(/https?:\/\/\S+/g, "")
            .trim();
        const descriptiveMedia = /ویدیو|فیلم|آموزش|جلسه|قسمت|درس|مشاهده|تماشا|پخش|تصویر اصلی|نمونه|راهنما|tutorial|video|watch|lesson/i;
        const hasExplicitPresentation =
            descriptiveMedia.test(`${label} ${surroundingText}`) &&
            (label.length > 8 || surroundingText.length > 12);
        const displayMode = hasExplicitPresentation ? "featured" : "compact";
        const videoInfo = getVideoInfo(parsed.href);

        if (videoInfo) {
            const media = makeMediaCard(videoInfo, label);
            media.dataset.displayMode = displayMode;
            link.replaceWith(media);
            return;
        }

        if (imagePattern.test(parsed.href)) {
            const image = document.createElement("img");
            image.src = parsed.href;
            image.alt = label || "تصویر آموزشی";
            image.loading = "lazy";
            image.referrerPolicy = "no-referrer";
            image.className = "assistant-image-preview";
            const wrapper = document.createElement("a");
            wrapper.href = parsed.href;
            wrapper.target = "_blank";
            wrapper.rel = "noopener noreferrer";
            wrapper.appendChild(image);
            wrapper.dataset.displayMode = displayMode;
            wrapper.classList.add("assistant-image-link");
            link.replaceWith(wrapper);
        }
    });

    // Keep wide tables readable: allow intrinsic width and scroll horizontally.
    element.querySelectorAll("table").forEach(table => {
        if (table.parentElement?.classList.contains("assistant-table-scroll")) return;
        const wrapper = document.createElement("div");
        wrapper.className = "assistant-table-scroll";
        table.parentNode.insertBefore(wrapper, table);
        wrapper.appendChild(table);
    });

    element.querySelectorAll("img").forEach(img => {
        if (img.closest(".assistant-video-preview")) return;
        img.loading = "lazy";
        img.referrerPolicy = "no-referrer";
        img.alt = img.alt || "تصویر";
        if (!img.closest("a")) {
            const wrapper = document.createElement("a");
            wrapper.href = img.src;
            wrapper.target = "_blank";
            wrapper.rel = "noopener noreferrer";
            img.replaceWith(wrapper);
            wrapper.appendChild(img);
        }
        img.classList.add("assistant-image-preview");
        const paragraph = img.closest("p, li") || img.parentElement;
        const context = (paragraph?.textContent || "").trim();
        const alt = (img.alt || "").trim();
        const descriptiveMedia = /ویدیو|فیلم|آموزش|جلسه|قسمت|درس|مشاهده|تماشا|تصویر اصلی|نمونه|راهنما|tutorial|video|lesson/i;
        const explicit = descriptiveMedia.test(`${alt} ${context}`) && (alt.length > 8 || context.length > 12);
        const mediaWrapper = img.closest("a");
        if (mediaWrapper && !mediaWrapper.dataset.displayMode) {
            mediaWrapper.dataset.displayMode = explicit ? "featured" : "compact";
            mediaWrapper.classList.add("assistant-image-link");
        }
    });

    // Unlabelled media links are attachments, not the main content: collect
    // them into a compact gallery before the message text. Explicitly described
    // educational media stays large and in its original position.
    const compactMedia = [...element.querySelectorAll('[data-display-mode="compact"]')];
    if (compactMedia.length) {
        const gallery = document.createElement("div");
        gallery.className = "assistant-media-gallery";
        compactMedia.forEach(media => {
            const holder = media.closest("p") || media;
            gallery.appendChild(media);
            if (holder !== media && !holder.textContent.trim() && !holder.querySelector("a, img, video, iframe")) {
                holder.remove();
            }
        });
        element.insertBefore(gallery, element.firstChild);
    }

    // Add one-click copy controls to code snippets and reusable quote/text blocks.
    function addCopyControl(container, rawText, label) {
        if (container.querySelector(":scope > .assistant-copy-button")) return;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "assistant-copy-button";
        button.innerHTML = '<i class="fa-regular fa-copy"></i><span>کپی</span>';
        button.addEventListener("click", async () => {
            const textToCopy = String(rawText || "").trim();
            try {
                if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(textToCopy);
                else {
                    const temp = document.createElement("textarea"); temp.value = textToCopy; temp.style.position = "fixed"; temp.style.opacity = "0";
                    document.body.appendChild(temp); temp.select(); document.execCommand("copy"); temp.remove();
                }
                button.innerHTML = '<i class="fa-solid fa-check"></i><span>کپی شد</span>';
                button.classList.add("copied");
                setTimeout(() => { button.innerHTML = '<i class="fa-regular fa-copy"></i><span>کپی</span>'; button.classList.remove("copied"); }, 1800);
            } catch { button.querySelector("span").textContent = "کپی نشد"; }
        });
        container.appendChild(button);
    }
    element.querySelectorAll("pre").forEach(pre => {
        const code = pre.querySelector("code");
        addCopyControl(pre, code ? code.innerText : pre.innerText, "کد");
        pre.classList.add("assistant-copyable-block");
    });
    element.querySelectorAll("blockquote").forEach(quote => {
        addCopyControl(quote, quote.innerText, "متن");
        quote.classList.add("assistant-copyable-block");
    });

    element.classList.add("rich-message");
    if (feedbackControls) element.appendChild(feedbackControls);
}


// CHAT STATE

function startConversation() {

    chatArea.classList.add("chat-started");

}


// COMMANDS

function renderCommands(filter = "") {

    commandList.innerHTML = "";

    const filtered = commands.filter(item =>

        item.command.toLowerCase().includes(filter.toLowerCase()) ||
        item.title.includes(filter)

    );

    filtered.forEach(item => {

        const button = document.createElement("button");

        button.className = "command-item";

        const details = document.createElement("div");

        const title = document.createElement("strong");

        title.textContent = item.command;

        const description = document.createElement("small");

        description.textContent = item.description;

        details.append(
            title,
            document.createElement("br"),
            description
        );

        const arrow = document.createElement("span");

        arrow.textContent = "↵";

        button.append(details, arrow);

        button.addEventListener("click", () => {

            input.value = item.command;

            popup.classList.remove("show");

            sendMessage();

        });

        commandList.appendChild(button);

    });

}


// HOURLY QUOTA UI
function showQuotaDialog(seconds) {
    let dialog = document.getElementById("quotaDialog");
    if (!dialog) {
        dialog = document.createElement("div");
        dialog.id = "quotaDialog";
        dialog.innerHTML = `
          <div class="quota-dialog-icon">⏳</div>
          <div class="quota-dialog-copy">
            <strong>سهمیه شما تمام شده است</strong>
            <span>۱ ساعت دیگر مجدداً سر بزنید.</span>
            <small id="quotaCountdown"></small>
          </div>`;
        document.body.appendChild(dialog);
    }
    dialog.classList.add("show");
    dialog.dataset.visiblePage = "chat";
    const countdown = document.getElementById("quotaCountdown");
    if (quotaTimer) clearInterval(quotaTimer);
    const endAt = Date.now() + Math.max(1, seconds) * 1000;
    const update = () => {
        const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
        const mins = Math.floor(left / 60);
        const secs = left % 60;
        countdown.textContent = left ? `زمان باقی‌مانده: ${mins}:${String(secs).padStart(2, "0")}` : "سهمیه دوباره فعال شد.";
        if (!left) {
            clearInterval(quotaTimer);
            quotaTimer = null;
            localStorage.removeItem("classroom_quota_locked_until");
            quotaLockedUntil = 0;
            dialog.classList.remove("show");
            input.disabled = false;
            sendButton.disabled = false;
            input.focus();
        }
    };
    update();
    quotaTimer = setInterval(update, 1000);
}

function applyQuotaLock(milliseconds) {
    const duration = Math.max(1000, milliseconds);
    quotaLockedUntil = Date.now() + duration;
    localStorage.setItem("classroom_quota_locked_until", String(quotaLockedUntil));
    input.disabled = true;
    sendButton.disabled = true;
    sendButton.classList.remove("sending");
    showQuotaDialog(Math.ceil(duration / 1000));
}

// SEND MESSAGE

async function sendMessage() {

    const text = input.value.trim();

    if (!text || !visitorName || isSending) return;

    startConversation();
    addMessage(text, "user");

    input.value = "";
    input.style.height = "48px";
    popup.classList.remove("show");

    isSending = true;
    sendButton.disabled = true;
    sendButton.classList.add("sending");

    const pending = addMessage("در حال بررسی اطلاعات کلاس...", "bot");

    try {
        const config = window.CLASSROOM_CONFIG || {
            chatFunctionUrl: "https://edcbccoybiezwyfmeqqa.supabase.co/functions/v1/classroom-chat",
            publishableKey: "sb_publishable_2tmZje7mFYhPek0BBhf_QQ_OTd2j9m-"
        };

        if (!config.chatFunctionUrl || !config.publishableKey) {
            throw new Error("تنظیمات اتصال Classroom کامل نیست.");
        }

        const response = await fetch(config.chatFunctionUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "apikey": config.publishableKey
            },
            body: JSON.stringify({
                message: text,
                visitorName,
                visitorId,
                isNewVisit: !sessionStorage.getItem("classroom_visit_registered"),
                history: chatHistory.slice(-10)
            })
        });

        const responseText = await response.text();
        let result = {};
        try {
            result = responseText ? JSON.parse(responseText) : {};
        } catch {
            throw new Error("پاسخ سرور قابل‌خواندن نیست. لطفاً دوباره تلاش کن.");
        }

        if (!response.ok) {
            if (response.status === 429 && result.code === "HOURLY_QUOTA_EXCEEDED") {
                renderAssistantMessage(pending, "سهمیه ارسال پیام شما به پایان رسیده است.");
                applyQuotaLock(Number(result.retry_after_seconds || 3600) * 1000);
                return;
            }
            if (response.status === 403 && result.code === "VISITOR_SUSPENDED") {
                throw new Error(result.error || "دسترسی این مرورگر توسط مدیر سایت تعلیق شده است.");
            }
            if (response.status === 401 || response.status === 403) {
                throw new Error("دسترسی به تابع برقرار نشد. گزینه Verify JWT تابع classroom-chat را در Supabase بررسی کن.");
            }
            throw new Error(
                result.error ||
                result.message ||
                `ارتباط با دستیار برقرار نشد (خطای ${response.status}).`
            );
        }

        sessionStorage.setItem("classroom_visit_registered", "1");
        const answer = (result.reply || result.answer || "پاسخی دریافت نشد.").trim();
        renderAssistantMessage(pending, answer);
        chatHistory.push(
            { role: "user", content: text },
            { role: "assistant", content: answer }
        );
        chatHistory = chatHistory.slice(-12);

    } catch (error) {
        console.error("Classroom chat error:", error);
        renderAssistantMessage(pending, error.message || "مشکلی در ارتباط پیش آمد. دوباره تلاش کن.");
    } finally {
        isSending = false;
        if (Date.now() >= quotaLockedUntil) {
            sendButton.disabled = false;
            input.disabled = false;
            sendButton.classList.remove("sending");
            input.focus();
        }
    }

}


sendButton.addEventListener("click", sendMessage);


input.addEventListener("keydown", event => {

    if (event.key === "Enter" && !event.shiftKey) {

        event.preventDefault();

        sendMessage();

    }

});


input.addEventListener("input", () => {

    input.style.height = "48px";

    input.style.height =
        Math.min(input.scrollHeight, 130) + "px";

    const value = input.value;

    if (value.startsWith("/")) {

        const filter = value.split(/\s+/)[0];

        renderCommands(filter);

        popup.classList.add("show");

    } else {

        popup.classList.remove("show");

    }

});


// SUGGESTIONS

document.querySelectorAll(".suggestion-card").forEach(card => {

    card.addEventListener("click", () => {

        input.value = card.dataset.message;

        sendMessage();

    });

});


// SIDEBAR NAVIGATION

const menuItems = document.querySelectorAll(".menu-item[data-page]");

const pages = {

    chat: document.getElementById("chatPage"),

    files: document.getElementById("filesPage"),

    share: document.getElementById("sharePage")

};


const pageTitles = {

    chat: "دستیار کلاس",

    files: "فایل‌های کلاس",

    share: "اشتراک‌گذاری"

};


menuItems.forEach(item => {

    item.addEventListener("click", () => {

        const pageName = item.dataset.page;

        menuItems.forEach(button => {

            button.classList.remove("active");

        });

        item.classList.add("active");

        Object.values(pages).forEach(page => {

            page.classList.remove("active");

        });

        pages[pageName].classList.add("active");
        const quotaDialog = document.getElementById("quotaDialog");
        if (quotaDialog) quotaDialog.classList.toggle("show", pageName === "chat" && Date.now() < quotaLockedUntil);
        document.getElementById("headerTitle").textContent = pageTitles[pageName];
        const descriptions = {
            chat: "پرسش و پاسخ درباره اطلاعات و برنامه‌های کلاس",
            files: "دسترسی به فایل‌ها و منابع منتشرشده کلاس",
            share: "اشتراک‌گذاری وب‌سایت با دیگران"
        };
        document.getElementById("headerDescription").textContent = descriptions[pageName];

    });

});


// THEME

function applyTheme(theme) {

    document.body.classList.toggle("dark", theme === "dark");

    const icon = themeToggle.querySelector("i");

    icon.className = theme === "dark"
        ? "fa-regular fa-sun"
        : "fa-regular fa-moon";

}


themeToggle.addEventListener("click", () => {

    const dark = !document.body.classList.contains("dark");

    const theme = dark ? "dark" : "light";

    localStorage.setItem("classroom_theme", theme);

    applyTheme(theme);

});


applyTheme(localStorage.getItem("classroom_theme") || "light");


// CONTACT MENU

headerMore.addEventListener("click", event => {

    event.stopPropagation();

    contactPopup.classList.toggle("show");

});


document.addEventListener("click", event => {

    if (
        !contactPopup.contains(event.target) &&
        !headerMore.contains(event.target)
    ) {

        contactPopup.classList.remove("show");

    }

});


// COPY PHONE NUMBERS

document.querySelectorAll(".contact-number").forEach(button => {

    button.addEventListener("click", async () => {

        const phone = button.dataset.phone;

        try {

            await navigator.clipboard.writeText(phone);

        } catch {

            const temp = document.createElement("textarea");

            temp.value = phone;

            document.body.appendChild(temp);

            temp.select();

            document.execCommand("copy");

            temp.remove();

        }

        const icon = button.querySelector(".copy-icon");

        icon.className = "fa-solid fa-check copy-icon";

        setTimeout(() => {

            icon.className = "fa-regular fa-copy copy-icon";

        }, 1500);

    });

});


// SHARE

const shareLink = document.getElementById("shareLink");

const copyShare = document.getElementById("copyShare");

const shareButton = document.getElementById("shareButton");


shareLink.value = location.href;


copyShare.addEventListener("click", async () => {

    try {

        await navigator.clipboard.writeText(shareLink.value);

        copyShare.innerHTML = '<i class="fa-solid fa-check"></i>';

    } catch {

        shareLink.select();

        document.execCommand("copy");

    }

});


shareButton.addEventListener("click", async () => {

    const data = {

        title: "Classroom",

        text: "به فضای اختصاصی کلاس ما سر بزن!",

        url: location.href

    };

    if (navigator.share) {

        try {

            await navigator.share(data);

        } catch {}

    } else {

        try {

            await navigator.clipboard.writeText(location.href);

            shareButton.innerHTML =
                '<i class="fa-solid fa-check"></i> لینک کپی شد';

        } catch {}

    }

});


// INITIALIZE

renderCommands();

async function checkMaintenanceMode() {
    const config = window.CLASSROOM_CONFIG || {};
    try {
        const url = `${(config.supabaseUrl || "").replace(/\/$/, "")}/rest/v1/site_settings?select=maintenance_enabled,maintenance_message&id=eq.1`;
        const response = await fetch(url, {headers:{apikey:config.publishableKey, Authorization:`Bearer ${config.publishableKey}`}});
        if (!response.ok) throw new Error(`Maintenance check failed: ${response.status}`);
        const rows = await response.json();
        const setting = rows && rows[0];
        const allowed = visitorName === "mmdmd999";
        if (setting?.maintenance_enabled && !allowed) {
            document.getElementById("maintenanceScreen").classList.remove("hidden");
            document.querySelector(".app-container").classList.add("hidden");
            document.getElementById("nameGate").classList.add("hidden");
            if (setting.maintenance_message) document.querySelector(".maintenance-card p").textContent = setting.maintenance_message;
            return;
        }
    } catch (error) { console.warn("Maintenance mode status could not be loaded:", error); }
    initializeVisitor();
}

checkMaintenanceMode();
if (quotaLockedUntil > Date.now()) {
    input.disabled = true;
    sendButton.disabled = true;
    showQuotaDialog(Math.ceil((quotaLockedUntil - Date.now()) / 1000));
} else if (quotaLockedUntil) {
    localStorage.removeItem("classroom_quota_locked_until");
    quotaLockedUntil = 0;
}

// CLASS FILES: public metadata and direct external URLs are stored in public.class_files.
// The admin panel does not upload or store file binaries.
const FILES_TABLE = "class_files";
const FILES_BUCKET = "class-files";

function getFileIcon(filename = "") {
    const ext = filename.split(".").pop().toLowerCase();
    const icons = {
        pdf: ["fa-file-pdf", "pdf"], doc: ["fa-file-word", "word"], docx: ["fa-file-word", "word"],
        xls: ["fa-file-excel", "excel"], xlsx: ["fa-file-excel", "excel"],
        ppt: ["fa-file-powerpoint", "powerpoint"], pptx: ["fa-file-powerpoint", "powerpoint"],
        zip: ["fa-file-zipper", "archive"], rar: ["fa-file-zipper", "archive"], "7z": ["fa-file-zipper", "archive"],
        jpg: ["fa-file-image", "image"], jpeg: ["fa-file-image", "image"], png: ["fa-file-image", "image"],
        mp3: ["fa-file-audio", "audio"], wav: ["fa-file-audio", "audio"],
        mp4: ["fa-file-video", "video"], mov: ["fa-file-video", "video"],
        txt: ["fa-file-lines", "text"], csv: ["fa-file-csv", "excel"]
    };
    return icons[ext] || ["fa-file", "generic"];
}

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[char]));
}

async function loadClassFiles() {
    const list = document.getElementById("classFilesList");
    if (!list) return;
    if (!navigator.onLine) {
        list.innerHTML = '<div class="files-empty"><i class="fa-solid fa-wifi"></i><strong>اتصال اینترنت برقرار نیست</strong><span>برای دریافت فهرست فایل‌ها دوباره آنلاین شو.</span></div>';
        return;
    }

    const config = window.CLASSROOM_CONFIG || {};
    const base = (config.supabaseUrl || "").replace(/\/$/, "");
    if (!base || !config.publishableKey) {
        list.innerHTML = '<div class="files-empty">تنظیمات دریافت فایل‌ها کامل نیست.</div>';
        return;
    }

    list.innerHTML = '<div class="files-loading"><i class="fa-solid fa-circle-notch fa-spin"></i><span>در حال دریافت فایل‌ها...</span></div>';
    try {
        const response = await fetch(`${base}/rest/v1/${FILES_TABLE}?select=id,subject,file_name,file_path,file_url,direct_url,is_active,created_at&is_active=eq.true&order=created_at.desc`, {
            headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}` }
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const files = await response.json();
        if (!files.length) {
            list.innerHTML = '<div class="files-empty"><i class="fa-regular fa-folder-open"></i><strong>هنوز فایلی منتشر نشده</strong><span>به‌محض اینکه مدیر فایلی اضافه کند، اینجا نمایش داده می‌شود.</span></div>';
            return;
        }

        list.innerHTML = "";
        files.forEach(file => {
            const filename = file.file_name || "class-file";
            const [icon, kind] = getFileIcon(filename);
            let downloadUrl = file.direct_url || file.file_url || "";
            if (!downloadUrl && file.file_path && /^https?:\/\//i.test(file.file_path)) downloadUrl = file.file_path;
            if (!downloadUrl && file.file_path) {
                downloadUrl = `${base}/storage/v1/object/public/${FILES_BUCKET}/${file.file_path.split("/").map(encodeURIComponent).join("/")}`;
            }

            const card = document.createElement("article");
            card.className = "class-file-card";
            card.innerHTML = `
                <div class="file-type-icon ${kind}"><i class="fa-solid ${icon}"></i></div>
                <div class="file-details">
                    <strong class="file-subject">${escapeHTML(file.subject || "بدون موضوع")}</strong>
                    <span class="file-name" title="${escapeHTML(filename)}">${escapeHTML(filename)}</span>
                </div>
                <a class="file-download ${downloadUrl ? "" : "disabled"}" ${downloadUrl ? `href="${escapeHTML(downloadUrl)}" download="${escapeHTML(filename)}" target="_blank" rel="noopener"` : 'aria-disabled="true"'} >
                    <i class="fa-solid fa-download"></i><span>دریافت فایل</span>
                </a>`;
            list.appendChild(card);
        });
    } catch (error) {
        console.error("Class files error:", error);
        list.innerHTML = '<div class="files-empty"><i class="fa-solid fa-triangle-exclamation"></i><strong>دریافت فایل‌ها ناموفق بود</strong><span>لطفاً کمی بعد دوباره تلاش کن.</span><button type="button" id="retryFiles">تلاش دوباره</button></div>';
        document.getElementById("retryFiles")?.addEventListener("click", loadClassFiles);
    }
}

document.querySelector('[data-page="files"]')?.addEventListener("click", loadClassFiles);
window.addEventListener("online", () => {
    if (document.getElementById("filesPage")?.classList.contains("active")) loadClassFiles();
});
