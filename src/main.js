const STORAGE_KEY = "cvflash_saved_cv_15bd_v1";
const BUSINESS_DAYS_RETENTION = 15;

let currentTemplate = "moderno";
let photoDataUrl = "https://ui-avatars.com/api/?name=Seu+Nome&background=059669&color=ffffff&size=256";
let showPhoto = true;
let isPaid = false;
let expiresAtMs = null;
let isLoadingAi = false;

let cvState = {
  fullName: "",
  jobTitle: "",
  phone: "",
  email: "",
  location: "",
  summary: "",
  skills: "",
  languages: "",
  experiences: [],
  educations: []
};

let chatHistory = [];
let hasStartedEditing = false;

function addBusinessDays(startDate, businessDays) {
  const result = new Date(startDate.getTime());
  let added = 0;
  while (added < businessDays) {
    result.setDate(result.getDate() + 1);
    const day = result.getDay();
    if (day !== 0 && day !== 6) {
      added += 1;
    }
  }
  return result;
}

function countRemainingBusinessDays(targetMs) {
  if (!targetMs) return 0;
  const now = new Date();
  const end = new Date(targetMs);
  if (now >= end) return 0;

  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const limit = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  let days = 0;

  while (cursor < limit) {
    cursor.setDate(cursor.getDate() + 1);
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) {
      days += 1;
    }
  }
  return Math.max(1, days);
}

function formatExpirationDate(ms) {
  if (!ms) return "";
  return new Date(ms).toLocaleDateString("pt-PT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

function savePaidStateToStorage() {
  if (!isPaid || !expiresAtMs) return;
  const payload = {
    isPaid: true,
    expiresAtMs,
    currentTemplate,
    photoDataUrl,
    showPhoto,
    cvState,
    chatHistory
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (_) {
    // Ignora falhas de quota se a foto for muito grande
  }
}

function clearStorageData() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (_) {}
  isPaid = false;
  expiresAtMs = null;
}

function loadPaidStateFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.isPaid || !parsed.expiresAtMs) {
      clearStorageData();
      return false;
    }

    if (Date.now() >= Number(parsed.expiresAtMs)) {
      clearStorageData();
      return false;
    }

    isPaid = true;
    expiresAtMs = Number(parsed.expiresAtMs);
    currentTemplate = parsed.currentTemplate || "moderno";
    photoDataUrl = parsed.photoDataUrl || photoDataUrl;
    showPhoto = parsed.showPhoto !== false;
    cvState = {
      fullName: parsed.cvState?.fullName || "",
      jobTitle: parsed.cvState?.jobTitle || "",
      phone: parsed.cvState?.phone || "",
      email: parsed.cvState?.email || "",
      location: parsed.cvState?.location || "",
      summary: parsed.cvState?.summary || "",
      skills: parsed.cvState?.skills || "",
      languages: parsed.cvState?.languages || "",
      experiences: Array.isArray(parsed.cvState?.experiences) ? parsed.cvState.experiences : [],
      educations: Array.isArray(parsed.cvState?.educations) ? parsed.cvState.educations : []
    };
    chatHistory = Array.isArray(parsed.chatHistory) ? parsed.chatHistory : [];
    hasStartedEditing = true;
    return true;
  } catch (_) {
    clearStorageData();
    return false;
  }
}

function updateLockAndRetentionUI(showBanner = false) {
  const watermark = document.getElementById("watermark");
  const badge = document.getElementById("status-badge");
  const topBtn = document.getElementById("top-action-btn");
  const banner = document.getElementById("retention-banner");
  const bannerText = document.getElementById("retention-banner-text");
  const pill = document.getElementById("retention-header-pill");

  if (isPaid && expiresAtMs && Date.now() < expiresAtMs) {
    const remDays = countRemainingBusinessDays(expiresAtMs);
    const expFormatted = formatExpirationDate(expiresAtMs);

    if (watermark) watermark.classList.add("hidden");
    if (badge) {
      badge.className = "text-[11px] bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full font-semibold";
      badge.textContent = `Desbloqueado • ${remDays} dia(s) útil(eis) restante(s)`;
    }
    if (topBtn) {
      topBtn.innerHTML = `
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/>
        </svg>
        <span>Baixar PDF</span>
      `;
    }
    if (pill) {
      pill.classList.remove("hidden");
      pill.textContent = `Salvo até ${expFormatted} (15 dias úteis)`;
    }
    if (bannerText) {
      bannerText.textContent = `O seu currículo está salvo neste navegador durante 15 dias úteis (válido até ${expFormatted}). Após esse prazo, será eliminado automaticamente.`;
    }
    if (banner && showBanner) {
      banner.classList.remove("hidden");
    }
  } else {
    if (isPaid && expiresAtMs && Date.now() >= expiresAtMs) {
      clearStorageData();
    }
    if (watermark) watermark.classList.remove("hidden");
    if (badge) {
      badge.className = "text-[11px] bg-amber-100 text-amber-800 border border-amber-200 px-2.5 py-0.5 rounded-full font-semibold";
      badge.textContent = "Prévia protegida";
    }
    if (pill) pill.classList.add("hidden");
    if (banner) banner.classList.add("hidden");
  }
}

function dismissRetentionBanner() {
  const banner = document.getElementById("retention-banner");
  if (banner) banner.classList.add("hidden");
}

function appendMessage(sender, text) {
  chatHistory.push({ sender, text });
  renderChat();
  if (isPaid) savePaidStateToStorage();
}

function renderChat() {
  const container = document.getElementById("chat-messages");
  if (!container) return;

  const messagesHtml = chatHistory.map(msg => {
    const isBot = msg.sender === "bot";
    return `
      <div class="flex ${isBot ? "justify-start" : "justify-end"}">
        <div class="${
          isBot
            ? "bg-slate-100 text-slate-800 border border-slate-200/80 rounded-xl rounded-tl-xs"
            : "bg-emerald-600 text-white font-medium rounded-xl rounded-tr-xs"
        } max-w-[86%] px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-line">
          ${escapeHtml(msg.text)}
        </div>
      </div>
    `;
  }).join("");

  const typingHtml = isLoadingAi
    ? `
      <div class="flex justify-start">
        <div class="bg-slate-100 text-slate-600 border border-slate-200/80 rounded-xl rounded-tl-xs px-3.5 py-2.5 text-xs font-medium">
          A organizar os seus dados e rever a escrita...
        </div>
      </div>
    `
    : "";

  container.innerHTML = messagesHtml + typingHtml;
  container.scrollTop = container.scrollHeight;
  renderQuickActions();
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderQuickActions() {
  const quickBox = document.getElementById("chat-quick-actions");
  if (!quickBox) return;

  const suggestions = [
    { label: "Sem experiência anterior", value: "Ainda não tenho experiência profissional anterior (primeiro emprego)." },
    { label: "Rever ortografia", value: "Reveja a ortografia e deixe o texto claro sem alterar os factos que informei." },
    { label: "Baixar PDF", value: "baixar" }
  ];

  quickBox.innerHTML = suggestions.map(act => `
    <button
      type="button"
      onclick="sendQuickReply('${act.value.replace(/'/g, "\'")}')"
      class="text-xs bg-white hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 border border-slate-200 hover:border-emerald-300 px-2.5 py-1 rounded-md font-medium transition cursor-pointer"
    >
      ${act.label}
    </button>
  `).join("");
}

function sendQuickReply(val) {
  if (val === "baixar") {
    openPaymentModal();
    return;
  }
  handleUserMessage(val);
}

function handleChatSubmit(event) {
  event.preventDefault();
  if (isLoadingAi) return;
  const input = document.getElementById("chat-input");
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  handleUserMessage(text);
}

function sanitizeAiCv(incoming) {
  const src = incoming && typeof incoming === "object" ? incoming : {};
  return {
    fullName: typeof src.fullName === "string" ? src.fullName.trim() : "",
    jobTitle: typeof src.jobTitle === "string" ? src.jobTitle.trim() : "",
    phone: typeof src.phone === "string" ? src.phone.trim() : "",
    email: typeof src.email === "string" ? src.email.trim() : "",
    location: typeof src.location === "string" ? src.location.trim() : "",
    summary: typeof src.summary === "string" ? src.summary.trim() : "",
    skills: typeof src.skills === "string" ? src.skills.trim() : "",
    languages: typeof src.languages === "string" ? src.languages.trim() : "",
    experiences: Array.isArray(src.experiences)
      ? src.experiences.map(e => ({
          role: typeof e?.role === "string" ? e.role.trim() : "",
          company: typeof e?.company === "string" ? e.company.trim() : "",
          period: typeof e?.period === "string" ? e.period.trim() : "",
          desc: typeof e?.desc === "string" ? e.desc.trim() : ""
        })).filter(e => e.role || e.company || e.period || e.desc)
      : [],
    educations: Array.isArray(src.educations)
      ? src.educations.map(ed => ({
          degree: typeof ed?.degree === "string" ? ed.degree.trim() : "",
          school: typeof ed?.school === "string" ? ed.school.trim() : "",
          year: typeof ed?.year === "string" ? ed.year.trim() : ""
        })).filter(ed => ed.degree || ed.school || ed.year)
      : []
  };
}

async function handleUserMessage(text) {
  if (!text || isLoadingAi) return;

  hasStartedEditing = true;
  appendMessage("user", text);

  isLoadingAi = true;
  const sendBtn = document.getElementById("chat-send-btn");
  if (sendBtn) sendBtn.disabled = true;
  renderChat();

  try {
    const historyToSend = chatHistory.slice(0, -1);
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        history: historyToSend,
        currentCv: cvState
      })
    });

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data?.error || "Não foi possível obter resposta do assistente.");
    }

    if (data.cv) {
      cvState = sanitizeAiCv(data.cv);
    }

    const replyText = typeof data.reply === "string" && data.reply.trim()
      ? data.reply.trim()
      : "Atualizei os dados no seu currículo. O que mais pretende acrescentar ou ajustar?";

    isLoadingAi = false;
    appendMessage("bot", replyText);
    renderCV();
    if (isPaid) savePaidStateToStorage();
  } catch (err) {
    isLoadingAi = false;
    appendMessage(
      "bot",
      `Não consegui ligar ao serviço agora (${err.message}). Pode tentar enviar novamente.`
    );
  } finally {
    if (sendBtn) sendBtn.disabled = false;
    renderChat();
  }
}

function restartChat() {
  clearStorageData();
  hasStartedEditing = false;
  isLoadingAi = false;
  currentTemplate = "moderno";
  showPhoto = true;
  photoDataUrl = "https://ui-avatars.com/api/?name=Seu+Nome&background=059669&color=ffffff&size=256";

  cvState = {
    fullName: "",
    jobTitle: "",
    phone: "",
    email: "",
    location: "",
    summary: "",
    skills: "",
    languages: "",
    experiences: [],
    educations: []
  };

  chatHistory = [];
  appendMessage(
    "bot",
    "Olá! Escreva livremente sobre si: o seu nome, o cargo pretendido, contactos, experiências reais, formação e competências. Eu organizo tudo no currículo ao lado sem inventar nada e corrigindo a escrita."
  );
  setTemplate("moderno");
  updateLockAndRetentionUI(false);
  renderCV();
}

function handlePhotoUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    photoDataUrl = e.target.result;
    showPhoto = true;
    hasStartedEditing = true;
    renderCV();
    if (isPaid) savePaidStateToStorage();
  };
  reader.readAsDataURL(file);
}

function setTemplate(tpl) {
  currentTemplate = tpl;
  document.querySelectorAll(".tpl-btn").forEach(btn => {
    btn.classList.remove("border-2", "border-emerald-600", "border-blue-600", "border-amber-600", "bg-emerald-50/70", "bg-blue-50/70", "bg-amber-50/70");
    btn.classList.add("border", "border-slate-200", "bg-white");
  });

  const activeBtn = document.getElementById("btn-tpl-" + tpl);
  if (activeBtn) {
    activeBtn.classList.remove("border", "border-slate-200", "bg-white");
    if (tpl === "moderno") {
      activeBtn.classList.add("border-2", "border-emerald-600", "bg-emerald-50/70");
    } else if (tpl === "criativo") {
      activeBtn.classList.add("border-2", "border-blue-600", "bg-blue-50/70");
    } else {
      activeBtn.classList.add("border-2", "border-amber-600", "bg-amber-50/70");
    }
  }

  renderCV();
  if (isPaid) savePaidStateToStorage();
}

function getPreviewData() {
  if (!hasStartedEditing && !cvState.fullName && !cvState.jobTitle && cvState.experiences.length === 0 && cvState.educations.length === 0) {
    return {
      name: "Carlos Alberto Mondlane",
      title: "Assistente Administrativo",
      phone: "+258 84 123 4567",
      email: "carlos.mondlane@email.com",
      location: "Matola, Moçambique",
      summary: "Exemplo de pré-visualização. Escreva os seus dados reais ao lado para substituir este modelo.",
      skillsList: ["Organização", "Atendimento", "Comunicação"],
      languages: "Português",
      expHtml: `
        <div class="mb-3">
          <div class="flex justify-between items-baseline">
            <h4 class="font-bold text-slate-900 text-sm">Assistente de Atendimento</h4>
            <span class="text-xs font-semibold text-emerald-700">2023 - 2024</span>
          </div>
          <div class="text-xs font-semibold text-slate-600 mb-1">Comércio Geral Lda</div>
          <p class="text-xs text-slate-700 leading-relaxed">Atendimento ao público, registo de pedidos e organização de ficheiros.</p>
        </div>
      `,
      eduHtml: `
        <div class="mb-2">
          <div class="flex justify-between items-baseline">
            <h4 class="font-bold text-slate-900 text-xs">Ensino Médio / Técnico</h4>
            <span class="text-xs text-slate-500">2022</span>
          </div>
          <div class="text-xs text-slate-600">Escola Secundária da Matola</div>
        </div>
      `
    };
  }

  const name = cvState.fullName || "Nome por preencher";
  const title = cvState.jobTitle || "";
  const phone = cvState.phone || "";
  const email = cvState.email || "";
  const location = cvState.location || "";
  const summary = cvState.summary || "";
  const skillsList = (cvState.skills || "").split(",").map(s => s.trim()).filter(Boolean);
  const languages = cvState.languages || "";

  const expHtml = cvState.experiences.length
    ? cvState.experiences.map(e => `
        <div class="mb-2.5">
          <div class="flex justify-between items-baseline gap-2">
            <h4 class="font-bold text-slate-900 text-sm">${escapeHtml(e.role || "Cargo")}</h4>
            <span class="text-xs font-semibold text-emerald-700 shrink-0">${escapeHtml(e.period)}</span>
          </div>
          ${e.company ? `<div class="text-xs font-semibold text-slate-600 mb-1">${escapeHtml(e.company)}</div>` : ""}
          ${e.desc ? `<p class="text-xs text-slate-700 leading-relaxed">${escapeHtml(e.desc)}</p>` : ""}
        </div>
      `).join("")
    : `<p class="text-xs text-slate-400 italic">Nenhuma experiência adicionada.</p>`;

  const eduHtml = cvState.educations.length
    ? cvState.educations.map(ed => `
        <div class="mb-2.5">
          <div class="flex justify-between items-baseline gap-2">
            <h4 class="font-bold text-slate-900 text-xs">${escapeHtml(ed.degree || "Formação")}</h4>
            <span class="text-xs text-slate-500 shrink-0">${escapeHtml(ed.year)}</span>
          </div>
          ${ed.school ? `<div class="text-xs text-slate-600">${escapeHtml(ed.school)}</div>` : ""}
        </div>
      `).join("")
    : `<p class="text-xs text-slate-400 italic">Nenhuma formação adicionada.</p>`;

  return { name, title, phone, email, location, summary, skillsList, languages, expHtml, eduHtml };
}

function renderCV() {
  const { name, title, phone, email, location, summary, skillsList, languages, expHtml, eduHtml } = getPreviewData();
  const contacts = [phone, email, location].filter(Boolean);

  let html = "";

  if (currentTemplate === "moderno") {
    html = `
      <div class="grid grid-cols-12 h-[295mm] max-h-[295mm] overflow-hidden">
        <div class="col-span-4 bg-emerald-950 text-white p-5 flex flex-col justify-between">
          <div>
            ${showPhoto ? `<img src="${photoDataUrl}" class="w-24 h-24 rounded-full object-cover mx-auto mb-4 border-4 border-emerald-400">` : ""}
            ${contacts.length ? `
              <div class="mb-2.5">
                <h3 class="text-xs font-bold uppercase tracking-widest text-emerald-300 border-b border-emerald-800 pb-1.5 mb-3">Contacto</h3>
                <ul class="space-y-2 text-xs text-emerald-50/90">
                  ${contacts.map(c => `<li>${escapeHtml(c)}</li>`).join("")}
                </ul>
              </div>
            ` : ""}

            ${skillsList.length ? `
              <div class="mb-2.5">
                <h3 class="text-xs font-bold uppercase tracking-widest text-emerald-300 border-b border-emerald-800 pb-1.5 mb-3">Competências</h3>
                <div class="flex flex-wrap gap-1.5">
                  ${skillsList.map(s => `<span class="bg-emerald-900/90 text-emerald-200 border border-emerald-700/60 text-[11px] px-2.5 py-1 rounded">${escapeHtml(s)}</span>`).join("")}
                </div>
              </div>
            ` : ""}

            ${languages ? `
              <div>
                <h3 class="text-xs font-bold uppercase tracking-widest text-emerald-300 border-b border-emerald-800 pb-1.5 mb-3">Idiomas</h3>
                <p class="text-xs text-emerald-50/90 leading-relaxed">${escapeHtml(languages)}</p>
              </div>
            ` : ""}
          </div>
          <div class="text-[10px] text-emerald-300/50 pt-6">CVFlash</div>
        </div>

        <div class="col-span-8 p-6 bg-white flex flex-col justify-between">
          <div class="border-b-2 border-emerald-600 pb-3 mb-4">
            <h1 class="text-2xl font-extrabold text-slate-900 tracking-tight">${escapeHtml(name)}</h1>
            ${title ? `<p class="text-base font-semibold text-emerald-700 mt-1">${escapeHtml(title)}</p>` : ""}
          </div>

          ${summary ? `
            <div class="mb-2.5">
              <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-400 mb-2">Resumo</h3>
              <p class="text-xs text-slate-700 leading-relaxed">${escapeHtml(summary)}</p>
            </div>
          ` : ""}

          <div class="mb-2.5">
            <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-400 mb-3">Experiência Profissional</h3>
            ${expHtml}
          </div>

          <div>
            <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-400 mb-3">Formação Académica</h3>
            ${eduHtml}
          </div>
        </div>
      </div>
    `;
  } else if (currentTemplate === "criativo") {
    html = `
      <div class="h-[295mm] max-h-[295mm] overflow-hidden bg-white">
        <div class="bg-gradient-to-r from-slate-900 via-blue-950 to-blue-800 text-white p-6 flex items-center gap-5">
          ${showPhoto ? `<img src="${photoDataUrl}" class="w-24 h-24 rounded-xl object-cover border-2 border-blue-300 shrink-0">` : ""}
          <div>
            <h1 class="text-3xl font-extrabold tracking-tight">${escapeHtml(name)}</h1>
            ${title ? `<p class="text-blue-200 font-semibold text-base mt-0.5">${escapeHtml(title)}</p>` : ""}
            ${contacts.length ? `
              <div class="flex flex-wrap gap-3 text-xs text-blue-100/90 mt-3">
                ${contacts.map(c => `<span>${escapeHtml(c)}</span>`).join("<span>•</span>")}
              </div>
            ` : ""}
          </div>
        </div>

        <div class="p-6 space-y-4">
          ${summary ? `
            <div class="bg-blue-50/60 p-4 rounded-lg border-l-4 border-blue-600">
              <h3 class="text-xs font-bold uppercase text-blue-900 mb-1">Resumo</h3>
              <p class="text-xs text-slate-700 leading-relaxed">${escapeHtml(summary)}</p>
            </div>
          ` : ""}

          <div>
            <h3 class="text-sm font-extrabold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">Experiência Profissional</h3>
            ${expHtml}
          </div>

          <div class="grid grid-cols-2 gap-6">
            <div>
              <h3 class="text-sm font-extrabold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">Formação Académica</h3>
              ${eduHtml}
            </div>
            <div>
              <h3 class="text-sm font-extrabold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 mb-3">Competências & Idiomas</h3>
              ${skillsList.length ? `
                <div class="flex flex-wrap gap-1.5 mb-3">
                  ${skillsList.map(s => `<span class="bg-blue-50 text-blue-900 border border-blue-200 text-[11px] font-semibold px-2.5 py-0.5 rounded-full">${escapeHtml(s)}</span>`).join("")}
                </div>
              ` : ""}
              ${languages ? `<p class="text-xs text-slate-700"><strong>Idiomas:</strong> ${escapeHtml(languages)}</p>` : ""}
            </div>
          </div>
        </div>
      </div>
    `;
  } else {
    html = `
      <div class="p-10 h-[295mm] max-h-[295mm] overflow-hidden bg-white">
        <div class="flex items-center justify-between border-b-2 border-amber-700 pb-5 mb-2.5">
          <div>
            <h1 class="text-3xl font-bold text-slate-900 uppercase tracking-wide">${escapeHtml(name)}</h1>
            ${title ? `<p class="text-sm font-semibold text-amber-800 mt-1">${escapeHtml(title)}</p>` : ""}
            ${contacts.length ? `<p class="text-xs text-slate-600 mt-2">${contacts.map(c => escapeHtml(c)).join(" • ")}</p>` : ""}
          </div>
          ${showPhoto ? `<img src="${photoDataUrl}" class="w-20 h-20 rounded-lg object-cover border border-amber-300">` : ""}
        </div>

        ${summary ? `
          <div class="mb-2.5">
            <h3 class="text-xs font-bold uppercase tracking-widest text-amber-900 border-b border-amber-200 pb-1 mb-2">Resumo</h3>
            <p class="text-xs text-slate-700 leading-relaxed">${escapeHtml(summary)}</p>
          </div>
        ` : ""}

        <div class="mb-2.5">
          <h3 class="text-xs font-bold uppercase tracking-widest text-amber-900 border-b border-amber-200 pb-1 mb-3">Experiência Profissional</h3>
          ${expHtml}
        </div>

        <div class="mb-2.5">
          <h3 class="text-xs font-bold uppercase tracking-widest text-amber-900 border-b border-amber-200 pb-1 mb-3">Formação Académica</h3>
          ${eduHtml}
        </div>

        <div class="grid grid-cols-2 gap-4">
          <div>
            <h3 class="text-xs font-bold uppercase tracking-widest text-amber-900 border-b border-amber-200 pb-1 mb-2">Competências</h3>
            <p class="text-xs text-slate-700">${skillsList.length ? skillsList.map(s => escapeHtml(s)).join(" • ") : "—"}</p>
          </div>
          <div>
            <h3 class="text-xs font-bold uppercase tracking-widest text-amber-900 border-b border-amber-200 pb-1 mb-2">Idiomas</h3>
            <p class="text-xs text-slate-700">${languages ? escapeHtml(languages) : "—"}</p>
          </div>
        </div>
      </div>
    `;
  }

  const target = document.getElementById("cv-content");
  if (target) target.innerHTML = html;
}

function openPaymentModal() {
  if (isPaid && expiresAtMs && Date.now() < expiresAtMs) {
    downloadPDF();
    return;
  }
  const modal = document.getElementById("payment-modal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closePaymentModal() {
  const modal = document.getElementById("payment-modal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

function confirmPaymentAndUnlock() {
  isPaid = true;
  expiresAtMs = addBusinessDays(new Date(), BUSINESS_DAYS_RETENTION).getTime();
  savePaidStateToStorage();
  closePaymentModal();
  updateLockAndRetentionUI(true);
  downloadPDF();
}

async function downloadPDF() {
  if (!isPaid || !expiresAtMs || Date.now() >= expiresAtMs) {
    clearStorageData();
    updateLockAndRetentionUI(false);
    openPaymentModal();
    return;
  }
  const element = document.getElementById("cv-paper");
  if (!element) return;

  const prevTransform = element.style.transform;
  element.style.transform = "none";

  const safeName = (cvState.fullName || "Curriculo").replace(/\s+/g, "_");
  const opt = {
    margin: 0,
    filename: `${safeName}_CVFlash.pdf`,
    image: { type: "jpeg", quality: 0.98 },
    html2canvas: {
      scale: 2,
      useCORS: true,
      scrollY: 0,
      windowWidth: element.scrollWidth,
      windowHeight: element.scrollHeight
    },
    jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
    pagebreak: { mode: ["avoid-all"] }
  };

  try {
    const worker = html2pdf().set(opt).from(element).toPdf();
    const pdf = await worker.get("pdf");
    while (pdf.internal.getNumberOfPages() > 1) {
      pdf.deletePage(pdf.internal.getNumberOfPages());
    }
    await worker.save();
  } finally {
    element.style.transform = prevTransform;
  }
}

window.handlePhotoUpload = handlePhotoUpload;
window.setTemplate = setTemplate;
window.handleChatSubmit = handleChatSubmit;
window.sendQuickReply = sendQuickReply;
window.restartChat = restartChat;
window.openPaymentModal = openPaymentModal;
window.closePaymentModal = closePaymentModal;
window.confirmPaymentAndUnlock = confirmPaymentAndUnlock;
window.dismissRetentionBanner = dismissRetentionBanner;
window.downloadPDF = downloadPDF;

const restored = loadPaidStateFromStorage();
if (!restored) {
  appendMessage(
    "bot",
    "Olá! Escreva livremente sobre si: o seu nome, o cargo pretendido, contactos, experiências reais, formação e competências. Eu organizo tudo no currículo ao lado sem inventar nada e corrigindo a escrita."
  );
} else {
  renderChat();
}
setTemplate(currentTemplate);
updateLockAndRetentionUI(false);
renderCV();
