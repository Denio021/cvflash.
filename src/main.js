const STORAGE_KEY = "cvflash_saved_cv_15bd_v2";
const BUSINESS_DAYS_RETENTION = 15;
const DEFAULT_AVATAR = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" fill="#065f46"/><circle cx="100" cy="76" r="34" fill="#d1fae5"/><path d="M36 176c0-34 28-56 64-56s64 22 64 56" fill="#d1fae5"/></svg>'
);

let currentTemplate = "moderno";
let photoDataUrl = DEFAULT_AVATAR;
let showPhoto = true;
let isPaid = false;
let expiresAtMs = null;

let botStep = 0;
let pendingExp = { role: "", company: "", period: "", desc: "" };
let pendingEdu = { degree: "", school: "", year: "" };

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

function cleanSpaces(str) {
  return String(str || "").replace(/\s+/g, " ").trim();
}

function toTitleCaseName(str) {
  const minor = new Set(["da", "de", "do", "das", "dos", "e"]);
  return cleanSpaces(str)
    .toLowerCase()
    .split(" ")
    .map((word, idx) => {
      if (!word) return "";
      if (idx > 0 && minor.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

function formatSentence(str) {
  let s = cleanSpaces(str);
  if (!s) return "";
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) {
    s += ".";
  }
  return s;
}

function formatTitlePhrase(str) {
  const s = cleanSpaces(str);
  if (!s) return "";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatSkillsList(str) {
  return cleanSpaces(str)
    .split(/[,;\n]+/)
    .map(item => {
      const cleaned = cleanSpaces(item);
      if (!cleaned) return "";
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    })
    .filter(Boolean)
    .join(", ");
}

function parseContactsInput(raw) {
  const text = cleanSpaces(raw);
  const parts = text.split(/[,;|\/]+/).map(p => cleanSpaces(p)).filter(Boolean);

  let foundEmail = "";
  let foundPhone = "";
  const leftover = [];

  for (const part of parts) {
    const emailMatch = part.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (emailMatch && !foundEmail) {
      foundEmail = emailMatch[0].toLowerCase();
      const restAfterEmail = cleanSpaces(part.replace(emailMatch[0], ""));
      if (restAfterEmail) leftover.push(restAfterEmail);
      continue;
    }

    const digitsCount = (part.match(/\d/g) || []).length;
    if (digitsCount >= 7 && !foundPhone) {
      foundPhone = part;
      continue;
    }

    leftover.push(part);
  }

  if (parts.length === 1 && !foundEmail && !foundPhone) {
    const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    let working = text;
    if (emailMatch) {
      foundEmail = emailMatch[0].toLowerCase();
      working = cleanSpaces(working.replace(emailMatch[0], ""));
    }
    const phoneMatch = working.match(/(\+?\d[\d\s()-]{6,}\d)/);
    if (phoneMatch) {
      foundPhone = cleanSpaces(phoneMatch[1]);
      working = cleanSpaces(working.replace(phoneMatch[1], ""));
    }
    if (working) {
      leftover.length = 0;
      leftover.push(working);
    }
  }

  if (foundPhone) cvState.phone = foundPhone;
  if (foundEmail) cvState.email = foundEmail;
  if (leftover.length > 0) {
    cvState.location = toTitleCaseName(leftover.join(", "));
  }
}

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
    botStep,
    cvState,
    chatHistory
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (_) {}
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
    photoDataUrl = parsed.photoDataUrl || DEFAULT_AVATAR;
    showPhoto = parsed.showPhoto !== false;
    botStep = typeof parsed.botStep === "number" ? parsed.botStep : 13;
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

function updateStepIndicator() {
  const label = document.getElementById("chat-step-label");
  if (!label) return;
  const map = {
    0: "Passo 1 de 8 • Nome completo",
    1: "Passo 2 de 8 • Cargo pretendido",
    2: "Passo 3 de 8 • Contactos e cidade",
    3: "Passo 4 de 8 • Resumo profissional",
    4: "Passo 5 de 8 • Experiência profissional",
    5: "Passo 5 de 8 • Empresa / Local",
    6: "Passo 5 de 8 • Período de trabalho",
    7: "Passo 5 de 8 • Atividades realizadas",
    8: "Passo 6 de 8 • Formação académica",
    9: "Passo 6 de 8 • Instituição de ensino",
    10: "Passo 6 de 8 • Ano de conclusão",
    11: "Passo 7 de 8 • Competências",
    12: "Passo 8 de 8 • Idiomas",
    13: "Currículo pronto • Pode editar qualquer campo"
  };
  label.textContent = map[botStep] || "Preenchimento assistido";
}

function appendMessage(sender, text) {
  chatHistory.push({ sender, text });
  renderChat();
  if (isPaid) savePaidStateToStorage();
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderChat() {
  const container = document.getElementById("chat-messages");
  if (!container) return;

  container.innerHTML = chatHistory.map(msg => {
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

  container.scrollTop = container.scrollHeight;
  updateStepIndicator();
  renderQuickActions();
}

function renderQuickActions() {
  const quickBox = document.getElementById("chat-quick-actions");
  if (!quickBox) return;

  let actions = [];

  if (botStep === 3) {
    actions = [{ label: "Pular resumo", value: "pular" }];
  } else if (botStep === 4) {
    actions = [
      { label: "Sem experiência (1º emprego)", value: "sem experiencia" },
      { label: "Ir para Formação", value: "pular" }
    ];
  } else if (botStep === 5 || botStep === 6 || botStep === 7) {
    actions = [{ label: "Pular este detalhe", value: "pular" }];
  } else if (botStep === 8) {
    actions = [{ label: "Pular formação", value: "pular" }];
  } else if (botStep === 9 || botStep === 10) {
    actions = [{ label: "Pular este detalhe", value: "pular" }];
  } else if (botStep === 11 || botStep === 12) {
    actions = [{ label: "Pular", value: "pular" }];
  } else if (botStep === 13) {
    actions = [
      { label: "+ Experiência", value: "cmd:add_exp" },
      { label: "+ Formação", value: "cmd:add_edu" },
      { label: "Editar Nome", value: "cmd:edit_name" },
      { label: "Editar Contactos", value: "cmd:edit_contacts" },
      { label: "Editar Resumo", value: "cmd:edit_summary" },
      { label: "Editar Competências", value: "cmd:edit_skills" },
      { label: "Baixar PDF", value: "cmd:download" }
    ];
  }

  quickBox.innerHTML = actions.map(act => `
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
  if (val === "cmd:download") {
    openPaymentModal();
    return;
  }
  if (val === "cmd:add_exp") {
    pendingExp = { role: "", company: "", period: "", desc: "" };
    botStep = 4;
    appendMessage("bot", "Qual foi o cargo ou função que desempenhou nesta experiência?");
    return;
  }
  if (val === "cmd:add_edu") {
    pendingEdu = { degree: "", school: "", year: "" };
    botStep = 8;
    appendMessage("bot", "Qual é o nome do curso, classe ou formação académica?");
    return;
  }
  if (val === "cmd:edit_name") {
    botStep = 0;
    appendMessage("bot", "Escreva o seu nome completo corrigido:");
    return;
  }
  if (val === "cmd:edit_contacts") {
    botStep = 2;
    appendMessage("bot", "Escreva os seus contactos separados por vírgula (ex.: +258 84 000 0000, email@exemplo.com, Maputo):");
    return;
  }
  if (val === "cmd:edit_summary") {
    botStep = 3;
    appendMessage("bot", "Escreva o novo resumo profissional (ou clique em 'Pular resumo' para deixar em branco):");
    return;
  }
  if (val === "cmd:edit_skills") {
    botStep = 11;
    appendMessage("bot", "Escreva as suas competências separadas por vírgula (ex.: Atendimento ao público, Excel, Organização):");
    return;
  }

  handleUserMessage(val);
}

function handleChatSubmit(event) {
  event.preventDefault();
  const input = document.getElementById("chat-input");
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  handleUserMessage(text);
}

function isSkipCommand(lower) {
  return lower === "pular" || lower === "não" || lower === "nao" || lower === "nenhum" || lower === "nenhuma" || lower === "-";
}

function handleUserMessage(rawText) {
  const text = cleanSpaces(rawText);
  if (!text) return;

  hasStartedEditing = true;
  appendMessage("user", text);

  const lower = text.toLowerCase();

  if (lower === "baixar pdf" || lower === "baixar") {
    appendMessage("bot", "A abrir a janela de exportação em PDF...");
    openPaymentModal();
    return;
  }
  if (lower === "adicionar experiencia" || lower === "nova experiencia" || lower === "+ experiencia") {
    pendingExp = { role: "", company: "", period: "", desc: "" };
    botStep = 4;
    appendMessage("bot", "Qual foi o cargo ou função que desempenhou?");
    return;
  }
  if (lower === "adicionar formacao" || lower === "nova formacao" || lower === "+ formacao") {
    pendingEdu = { degree: "", school: "", year: "" };
    botStep = 8;
    appendMessage("bot", "Qual é o nome do curso ou nível de formação?");
    return;
  }

  switch (botStep) {
    case 0: {
      cvState.fullName = toTitleCaseName(text);
      renderCV();
      if (cvState.jobTitle) {
        botStep = 13;
        appendMessage("bot", `Nome atualizado para "${cvState.fullName}". O que mais deseja alterar?`);
      } else {
        botStep = 1;
        appendMessage("bot", `Perfeito, ${cvState.fullName}! Qual é o cargo ou área profissional que pretende no currículo?`);
      }
      break;
    }

    case 1: {
      cvState.jobTitle = formatTitlePhrase(text);
      renderCV();
      botStep = 2;
      appendMessage("bot", "Agora informe o seu telefone, e-mail e cidade/província separados por vírgula (ex.: +258 84 123 4567, nome@email.com, Matola):");
      break;
    }

    case 2: {
      parseContactsInput(text);
      renderCV();
      if (cvState.summary || cvState.experiences.length > 0) {
        botStep = 13;
        appendMessage("bot", "Contactos atualizados no currículo! Deseja alterar mais alguma secção?");
      } else {
        botStep = 3;
        appendMessage("bot", "Escreva um breve resumo sobre si e o seu objetivo profissional (ou clique em 'Pular resumo'):");
      }
      break;
    }

    case 3: {
      if (isSkipCommand(lower)) {
        cvState.summary = "";
      } else {
        cvState.summary = formatSentence(text);
      }
      renderCV();
      if (cvState.experiences.length > 0 || cvState.educations.length > 0) {
        botStep = 13;
        appendMessage("bot", "Resumo atualizado! Pode escolher outra secção abaixo ou clicar em 'Baixar PDF'.");
      } else {
        botStep = 4;
        appendMessage("bot", "Vamos às experiências profissionais. Qual foi o cargo mais recente que ocupou? (Se nunca trabalhou, clique em 'Sem experiência').");
      }
      break;
    }

    case 4: {
      if (lower.includes("sem experiencia") || lower.includes("sem experiência") || lower.includes("primeiro emprego") || isSkipCommand(lower)) {
        botStep = 8;
        appendMessage("bot", "Sem problemas! Passamos para a formação académica. Qual é o seu curso, classe concluída ou formação?");
      } else {
        pendingExp = { role: formatTitlePhrase(text), company: "", period: "", desc: "" };
        botStep = 5;
        appendMessage("bot", `Em que empresa ou organização trabalhou como ${pendingExp.role}?`);
      }
      break;
    }

    case 5: {
      pendingExp.company = isSkipCommand(lower) ? "" : toTitleCaseName(text);
      botStep = 6;
      appendMessage("bot", "Qual foi o período em que trabalhou lá? (ex.: 2023 - 2025 ou Jan 2024 - Atual)");
      break;
    }

    case 6: {
      pendingExp.period = isSkipCommand(lower) ? "" : formatTitlePhrase(text);
      botStep = 7;
      appendMessage("bot", "Descreva brevemente o que fazia nesse cargo (ou clique em 'Pular este detalhe'):");
      break;
    }

    case 7: {
      pendingExp.desc = isSkipCommand(lower) ? "" : formatSentence(text);
      cvState.experiences.push({ ...pendingExp });
      pendingExp = { role: "", company: "", period: "", desc: "" };
      renderCV();
      botStep = 8;
      appendMessage("bot", "Experiência adicionada ao currículo! Agora, qual é a sua formação académica ou curso concluído? (Se quiser adicionar outra experiência depois, há um botão no final).");
      break;
    }

    case 8: {
      if (isSkipCommand(lower)) {
        botStep = 11;
        appendMessage("bot", "Quais são as suas principais competências? Escreva separadas por vírgula (ex.: Atendimento ao cliente, Informática, Organização):");
      } else {
        pendingEdu = { degree: formatTitlePhrase(text), school: "", year: "" };
        botStep = 9;
        appendMessage("bot", "Em que escola, instituto ou universidade fez essa formação?");
      }
      break;
    }

    case 9: {
      pendingEdu.school = isSkipCommand(lower) ? "" : toTitleCaseName(text);
      botStep = 10;
      appendMessage("bot", "Em que ano concluiu (ou está a frequentar)? (ex.: 2023 ou A frequentar)");
      break;
    }

    case 10: {
      pendingEdu.year = isSkipCommand(lower) ? "" : formatTitlePhrase(text);
      cvState.educations.push({ ...pendingEdu });
      pendingEdu = { degree: "", school: "", year: "" };
      renderCV();
      botStep = 11;
      appendMessage("bot", "Formação adicionada! Agora escreva as suas competências separadas por vírgula (ex.: Atendimento, Caixa, Word e Excel):");
      break;
    }

    case 11: {
      cvState.skills = isSkipCommand(lower) ? "" : formatSkillsList(text);
      renderCV();
      if (cvState.languages) {
        botStep = 13;
        appendMessage("bot", "Competências atualizadas! O seu currículo está completo.");
      } else {
        botStep = 12;
        appendMessage("bot", "Por fim, quais idiomas fala? (ex.: Português, Inglês básico)");
      }
      break;
    }

    case 12: {
      cvState.languages = isSkipCommand(lower) ? "" : formatSkillsList(text);
      renderCV();
      botStep = 13;
      appendMessage("bot", "Tudo pronto! O seu currículo A4 já está montado ao lado com os seus dados reais. Pode escolher outro modelo no topo, usar os botões abaixo para acrescentar/editar algo ou clicar em 'Baixar PDF'.");
      break;
    }

    case 13:
    default: {
      if (lower.includes("@") || /\+?\d[\d\s()-]{6,}\d/.test(text)) {
        parseContactsInput(text);
        renderCV();
        appendMessage("bot", "Atualizei os seus contactos na folha ao lado!");
      } else {
        appendMessage("bot", "Use os botões rápidos abaixo (+ Experiência, + Formação, Editar Nome, Editar Contactos, Editar Resumo ou Editar Competências) para escolher exatamente o que deseja atualizar.");
      }
      break;
    }
  }

  if (isPaid) savePaidStateToStorage();
}

function restartChat() {
  clearStorageData();
  hasStartedEditing = false;
  botStep = 0;
  pendingExp = { role: "", company: "", period: "", desc: "" };
  pendingEdu = { degree: "", school: "", year: "" };
  currentTemplate = "moderno";
  showPhoto = true;
  photoDataUrl = DEFAULT_AVATAR;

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
    "Olá! Vamos montar o seu currículo profissional em menos de 2 minutos — sem inventar dados e organizando tudo automaticamente na folha A4.\n\nPara começar, qual é o seu nome completo?"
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
      summary: "Exemplo de pré-visualização. Responda às perguntas ao lado para preencher com os seus dados reais.",
      skillsList: ["Organização", "Atendimento", "Comunicação"],
      languages: "Português",
      expHtml: `
        <div style="margin-bottom:8px;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
            <h4 style="margin:0;font-weight:700;color:#0f172a;font-size:12.5px;">Assistente de Atendimento</h4>
            <span style="font-size:10.5px;font-weight:700;color:#047857;white-space:nowrap;">2023 - 2024</span>
          </div>
          <div style="font-size:11.5px;font-weight:600;color:#475569;margin-top:1px;">Comércio Geral Lda</div>
          <p style="margin:2px 0 0 0;font-size:11.5px;color:#334155;line-height:1.35;">Atendimento ao público, registo de pedidos e organização de ficheiros.</p>
        </div>
      `,
      eduHtml: `
        <div style="margin-bottom:6px;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
            <h4 style="margin:0;font-weight:700;color:#0f172a;font-size:12px;">Ensino Médio / Técnico</h4>
            <span style="font-size:10.5px;color:#64748b;white-space:nowrap;">2022</span>
          </div>
          <div style="font-size:11.5px;color:#475569;margin-top:1px;">Escola Secundária da Matola</div>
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
        <div style="margin-bottom:8px;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
            <h4 style="margin:0;font-weight:700;color:#0f172a;font-size:12.5px;">${escapeHtml(e.role || "Cargo")}</h4>
            <span style="font-size:10.5px;font-weight:700;color:#047857;white-space:nowrap;">${escapeHtml(e.period)}</span>
          </div>
          ${e.company ? `<div style="font-size:11.5px;font-weight:600;color:#475569;margin-top:1px;">${escapeHtml(e.company)}</div>` : ""}
          ${e.desc ? `<p style="margin:2px 0 0 0;font-size:11.5px;color:#334155;line-height:1.35;">${escapeHtml(e.desc)}</p>` : ""}
        </div>
      `).join("")
    : `<p style="margin:0;font-size:11.5px;color:#94a3b8;font-style:italic;">Nenhuma experiência adicionada.</p>`;

  const eduHtml = cvState.educations.length
    ? cvState.educations.map(ed => `
        <div style="margin-bottom:6px;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
            <h4 style="margin:0;font-weight:700;color:#0f172a;font-size:12px;">${escapeHtml(ed.degree || "Formação")}</h4>
            <span style="font-size:10.5px;color:#64748b;white-space:nowrap;">${escapeHtml(ed.year)}</span>
          </div>
          ${ed.school ? `<div style="font-size:11.5px;color:#475569;margin-top:1px;">${escapeHtml(ed.school)}</div>` : ""}
        </div>
      `).join("")
    : `<p style="margin:0;font-size:11.5px;color:#94a3b8;font-style:italic;">Nenhuma formação adicionada.</p>`;

  return { name, title, phone, email, location, summary, skillsList, languages, expHtml, eduHtml };
}

function renderCV() {
  const { name, title, phone, email, location, summary, skillsList, languages, expHtml, eduHtml } = getPreviewData();
  const contacts = [phone, email, location].filter(Boolean);

  let html = "";

  if (currentTemplate === "moderno") {
    html = `
      <div style="display:flex;width:794px;height:1122px;overflow:hidden;background:#ffffff;box-sizing:border-box;">
        <aside style="width:245px;min-width:245px;max-width:245px;background:#064e3b;color:#ffffff;padding:24px 20px;display:flex;flex-direction:column;justify-content:space-between;box-sizing:border-box;">
          <div>
            ${showPhoto ? `<img src="${photoDataUrl}" alt="Foto" style="width:88px;height:88px;border-radius:9999px;object-fit:cover;margin:0 auto 18px auto;border:3px solid #34d399;display:block;">` : ""}

            ${contacts.length ? `
              <div style="margin-bottom:18px;">
                <h3 style="margin:0 0 8px 0;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.1em;color:#6ee7b7;border-bottom:1px solid #065f46;padding-bottom:4px;">Contacto</h3>
                <ul style="margin:0;padding:0;list-style:none;font-size:11.5px;color:#ecfdf5;line-height:1.45;word-break:break-word;">
                  ${contacts.map(c => `<li style="margin-bottom:4px;">${escapeHtml(c)}</li>`).join("")}
                </ul>
              </div>
            ` : ""}

            ${skillsList.length ? `
              <div style="margin-bottom:18px;">
                <h3 style="margin:0 0 8px 0;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.1em;color:#6ee7b7;border-bottom:1px solid #065f46;padding-bottom:4px;">Competências</h3>
                <div style="display:flex;flex-wrap:wrap;gap:5px;">
                  ${skillsList.map(s => `<span style="background:#065f46;color:#d1fae5;border:1px solid #047857;font-size:10.5px;padding:2px 7px;border-radius:4px;">${escapeHtml(s)}</span>`).join("")}
                </div>
              </div>
            ` : ""}

            ${languages ? `
              <div>
                <h3 style="margin:0 0 6px 0;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.1em;color:#6ee7b7;border-bottom:1px solid #065f46;padding-bottom:4px;">Idiomas</h3>
                <p style="margin:0;font-size:11.5px;color:#ecfdf5;line-height:1.4;word-break:break-word;">${escapeHtml(languages)}</p>
              </div>
            ` : ""}
          </div>
          <div style="font-size:9.5px;color:rgba(167,243,208,0.65);padding-top:10px;">CVFlash</div>
        </aside>

        <section style="width:549px;min-width:549px;max-width:549px;padding:24px 26px;background:#ffffff;display:flex;flex-direction:column;justify-content:flex-start;gap:14px;box-sizing:border-box;">
          <div style="border-bottom:2px solid #059669;padding-bottom:10px;">
            <h1 style="margin:0;font-size:21px;font-weight:800;color:#0f172a;letter-spacing:-0.015em;line-height:1.2;">${escapeHtml(name)}</h1>
            ${title ? `<p style="margin:3px 0 0 0;font-size:12.5px;font-weight:600;color:#047857;">${escapeHtml(title)}</p>` : ""}
          </div>

          ${summary ? `
            <div>
              <h3 style="margin:0 0 4px 0;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;">Resumo</h3>
              <p style="margin:0;font-size:11.5px;color:#334155;line-height:1.4;">${escapeHtml(summary)}</p>
            </div>
          ` : ""}

          <div>
            <h3 style="margin:0 0 6px 0;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;">Experiência Profissional</h3>
            ${expHtml}
          </div>

          <div>
            <h3 style="margin:0 0 6px 0;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;">Formação Académica</h3>
            ${eduHtml}
          </div>
        </section>
      </div>
    `;
  } else if (currentTemplate === "criativo") {
    html = `
      <div style="width:794px;height:1122px;overflow:hidden;background:#ffffff;display:flex;flex-direction:column;box-sizing:border-box;">
        <header style="background:linear-gradient(90deg,#0f172a 0%,#172554 55%,#1e40af 100%);color:#ffffff;padding:22px 26px;display:flex;align-items:center;gap:18px;box-sizing:border-box;">
          ${showPhoto ? `<img src="${photoDataUrl}" alt="Foto" style="width:82px;height:82px;border-radius:10px;object-fit:cover;border:2px solid #93c5fd;flex-shrink:0;display:block;">` : ""}
          <div>
            <h1 style="margin:0;font-size:21px;font-weight:800;letter-spacing:-0.015em;">${escapeHtml(name)}</h1>
            ${title ? `<p style="margin:3px 0 0 0;color:#bfdbfe;font-weight:600;font-size:12.5px;">${escapeHtml(title)}</p>` : ""}
            ${contacts.length ? `
              <div style="display:flex;flex-wrap:wrap;gap:8px;font-size:11px;color:#dbeafe;margin-top:6px;">
                ${contacts.map(c => `<span>${escapeHtml(c)}</span>`).join("<span>•</span>")}
              </div>
            ` : ""}
          </div>
        </header>

        <div style="padding:22px 26px;display:flex;flex-direction:column;gap:14px;box-sizing:border-box;">
          ${summary ? `
            <div style="background:#eff6ff;padding:10px 14px;border-radius:6px;border-left:4px solid #2563eb;">
              <h3 style="margin:0 0 3px 0;font-size:10px;font-weight:800;text-transform:uppercase;color:#1e3a8a;">Resumo</h3>
              <p style="margin:0;font-size:11.5px;color:#334155;line-height:1.4;">${escapeHtml(summary)}</p>
            </div>
          ` : ""}

          <div>
            <h3 style="margin:0 0 6px 0;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#0f172a;border-bottom:1px solid #e2e8f0;padding-bottom:4px;">Experiência Profissional</h3>
            ${expHtml}
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;">
            <div>
              <h3 style="margin:0 0 6px 0;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#0f172a;border-bottom:1px solid #e2e8f0;padding-bottom:4px;">Formação Académica</h3>
              ${eduHtml}
            </div>
            <div>
              <h3 style="margin:0 0 6px 0;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#0f172a;border-bottom:1px solid #e2e8f0;padding-bottom:4px;">Competências & Idiomas</h3>
              ${skillsList.length ? `
                <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;">
                  ${skillsList.map(s => `<span style="background:#eff6ff;color:#1e3a8a;border:1px solid #bfdbfe;font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:9999px;">${escapeHtml(s)}</span>`).join("")}
                </div>
              ` : ""}
              ${languages ? `<p style="margin:0;font-size:11.5px;color:#334155;"><strong>Idiomas:</strong> ${escapeHtml(languages)}</p>` : ""}
            </div>
          </div>
        </div>
      </div>
    `;
  } else {
    html = `
      <div style="width:794px;height:1122px;overflow:hidden;background:#ffffff;padding:24px 28px;display:flex;flex-direction:column;gap:14px;box-sizing:border-box;">
        <header style="display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #b45309;padding-bottom:12px;gap:14px;">
          <div>
            <h1 style="margin:0;font-size:20px;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:0.03em;">${escapeHtml(name)}</h1>
            ${title ? `<p style="margin:3px 0 0 0;font-size:12.5px;font-weight:600;color:#92400e;">${escapeHtml(title)}</p>` : ""}
            ${contacts.length ? `<p style="margin:5px 0 0 0;font-size:11px;color:#475569;">${contacts.map(c => escapeHtml(c)).join(" • ")}</p>` : ""}
          </div>
          ${showPhoto ? `<img src="${photoDataUrl}" alt="Foto" style="width:76px;height:76px;border-radius:8px;object-fit:cover;border:1px solid #fcd34d;flex-shrink:0;display:block;">` : ""}
        </header>

        ${summary ? `
          <div>
            <h3 style="margin:0 0 4px 0;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#78350f;border-bottom:1px solid #fde68a;padding-bottom:3px;">Resumo</h3>
            <p style="margin:0;font-size:11.5px;color:#334155;line-height:1.4;">${escapeHtml(summary)}</p>
          </div>
        ` : ""}

        <div>
          <h3 style="margin:0 0 6px 0;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#78350f;border-bottom:1px solid #fde68a;padding-bottom:3px;">Experiência Profissional</h3>
          ${expHtml}
        </div>

        <div>
          <h3 style="margin:0 0 6px 0;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#78350f;border-bottom:1px solid #fde68a;padding-bottom:3px;">Formação Académica</h3>
          ${eduHtml}
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;">
          <div>
            <h3 style="margin:0 0 4px 0;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#78350f;border-bottom:1px solid #fde68a;padding-bottom:3px;">Competências</h3>
            <p style="margin:0;font-size:11.5px;color:#334155;">${skillsList.length ? skillsList.map(s => escapeHtml(s)).join(" • ") : "—"}</p>
          </div>
          <div>
            <h3 style="margin:0 0 4px 0;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#78350f;border-bottom:1px solid #fde68a;padding-bottom:3px;">Idiomas</h3>
            <p style="margin:0;font-size:11.5px;color:#334155;">${languages ? escapeHtml(languages) : "—"}</p>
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
      allowTaint: true,
      scrollX: 0,
      scrollY: 0,
      width: 794,
      height: 1122,
      windowWidth: 1280,
      windowHeight: 1122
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
    "Olá! Vamos montar o seu currículo profissional em menos de 2 minutos — sem inventar dados e organizando tudo automaticamente na folha A4.\n\nPara começar, qual é o seu nome completo?"
  );
} else {
  renderChat();
}
setTemplate(currentTemplate);
updateLockAndRetentionUI(false);
renderCV();
