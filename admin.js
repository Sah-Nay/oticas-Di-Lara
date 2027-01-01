document.addEventListener("DOMContentLoaded", () => {
  if (window.lucide) lucide.createIcons();
  const $ = s => document.querySelector(s);
  const adminMain = $(".admin-main");
  const loginPanel = $("#loginPanel"), dashboard = $("#dashboard"), loginForm = $("#loginForm");
  const loginMessage = $("#loginMessage"), adminMessage = $("#adminMessage");
  const mfaPanel = $("#mfaPanel"), mfaForm = $("#mfaForm"), mfaMessage = $("#mfaMessage");
  const db = window.diLaraSupabase;
  let mfaFactorId = null;
  $("#adminYear").textContent = new Date().getFullYear();
  $("#filterDate").value = new Date().toISOString().slice(0,10);

  function feedback(el, text, type="") { el.textContent = text; el.className = type ? `form-message ${type}` : "form-message"; }
  function resetMfaPanel() {
    mfaFactorId = null;
    mfaForm.reset();
    $("#mfaSetup").classList.add("hidden");
    $("#mfaQrCode").removeAttribute("src");
    $("#mfaSecret").textContent = "";
    $("#mfaMessage").textContent = "";
  }
  function technicalEmail(id) {
    const clean = id.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
    return `${clean}@${window.DI_LARA_CONFIG.STAFF_LOGIN_DOMAIN}`;
  }
  async function verifyStaff() {
    const { data: assurance, error: assuranceError } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assuranceError) throw assuranceError;
    if (assurance.currentLevel !== "aal2") return false;
    const { data: { user } } = await db.auth.getUser();
    if (!user) return false;
    const { data, error } = await db.from("profissionais").select("id_profissional,nome,ativo").eq("auth_user_id", user.id).eq("ativo", true).maybeSingle();
    if (error || !data) {
      await db.auth.signOut();
      dashboard.classList.add("hidden");
      loginPanel.classList.remove("hidden");
      adminMain.classList.add("login-layout");
      feedback(loginMessage, "Esta conta não está autorizada como profissional ativo.", "error");
      return false;
    }
    mfaPanel.classList.add("hidden");
    loginPanel.classList.add("hidden");
    adminMain.classList.remove("login-layout");
    dashboard.classList.remove("hidden");
    $("#welcomeText").textContent = `Olá, ${data.nome}. Seu acesso está ativo (${data.id_profissional}).`;
    await loadDashboard(); return true;
  }
  async function prepareMfa() {
    const { data, error } = await db.auth.mfa.listFactors();
    if (error) throw error;
    const factors = data.totp || [];
    const verifiedFactor = factors.find(factor => factor.status === "verified");

    mfaPanel.classList.remove("hidden");
    loginPanel.classList.add("hidden");
    $("#mfaSetup").classList.add("hidden");
    feedback(mfaMessage, "");

    if (verifiedFactor) {
      mfaFactorId = verifiedFactor.id;
      $("#mfaDescription").textContent = "Digite o código temporário do seu app autenticador.";
      return;
    }

    for (const factor of factors) {
      const { error: removeError } = await db.auth.mfa.unenroll({ factorId: factor.id });
      if (removeError) throw removeError;
    }
    const { data: enrollment, error: enrollmentError } = await db.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "Óticas Di Lara"
    });
    if (enrollmentError) throw enrollmentError;

    mfaFactorId = enrollment.id;
    $("#mfaDescription").textContent = "Configure um app autenticador, escaneie o QR code e digite o código gerado para ativar a verificação.";
    $("#mfaQrCode").src = enrollment.totp.qr_code;
    $("#mfaSecret").textContent = enrollment.totp.secret;
    $("#mfaSetup").classList.remove("hidden");
  }
  async function continueAuthentication() {
    const { data: { session }, error: sessionError } = await db.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session) return;

    const { data: assurance, error: assuranceError } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assuranceError) throw assuranceError;
    if (assurance.currentLevel === "aal2") {
      await verifyStaff();
      return;
    }
    await prepareMfa();
  }
  loginForm.addEventListener("submit", async e => {
    e.preventDefault(); feedback(loginMessage, "");
    if (!db || window.DI_LARA_CONFIG.SUPABASE_URL.includes("COLOQUE_AQUI")) { feedback(loginMessage, "Configure o Supabase em config.js.", "error"); return; }
    const id = $("#professionalId").value.trim(), password = $("#password").value;
    const button = loginForm.querySelector("button"); button.disabled = true; button.textContent = "Verificando...";
    try {
      const { error } = await db.auth.signInWithPassword({ email: technicalEmail(id), password });
      if (error) throw error;
      await continueAuthentication();
    } catch (err) { feedback(mfaPanel.classList.contains("hidden") ? loginMessage : mfaMessage, "Não foi possível iniciar a verificação em duas etapas. Confira a configuração de MFA no Supabase e tente novamente.", "error"); console.error(err); }
    finally { button.disabled = false; button.innerHTML = 'Entrar no painel <i data-lucide="log-in"></i>'; if (window.lucide) lucide.createIcons(); }
  });
  mfaForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!mfaFactorId) { feedback(mfaMessage, "Não há um fator de autenticação ativo. Saia e tente entrar novamente.", "error"); return; }
    const button = $("#mfaSubmit");
    button.disabled = true;
    button.textContent = "Verificando...";
    feedback(mfaMessage, "");
    try {
      const { error } = await db.auth.mfa.challengeAndVerify({
        factorId: mfaFactorId,
        code: $("#mfaCode").value.trim()
      });
      if (error) throw error;
    } catch (error) {
      feedback(mfaMessage, "Código inválido ou expirado. Confira o app autenticador e tente novamente.", "error");
      console.error(error);
      button.disabled = false;
      button.textContent = "Verificar código";
      return;
    }
    resetMfaPanel();
    mfaPanel.classList.add("hidden");
    try {
      if (!(await verifyStaff()) && loginPanel.classList.contains("hidden")) {
        const { error } = await db.auth.signOut();
        if (error) console.error(error);
        loginPanel.classList.remove("hidden");
        adminMain.classList.add("login-layout");
        feedback(loginMessage, "Esta conta não está autorizada como profissional ativo.", "error");
      }
    } catch (error) {
      const { error: signOutError } = await db.auth.signOut();
      if (signOutError) console.error(signOutError);
      loginPanel.classList.remove("hidden");
      adminMain.classList.add("login-layout");
      feedback(loginMessage, "Não foi possível carregar o painel depois da verificação. Entre novamente.", "error");
      console.error(error);
    } finally {
      button.disabled = false;
      button.textContent = "Verificar código";
    }
  });
  $("#mfaBackButton").addEventListener("click", async () => {
    const { error } = await db.auth.signOut();
    if (error) { feedback(mfaMessage, "Não foi possível encerrar a sessão.", "error"); console.error(error); return; }
    resetMfaPanel();
    mfaPanel.classList.add("hidden");
    loginPanel.classList.remove("hidden");
    loginForm.reset();
  });
  $("#logoutButton").addEventListener("click", async () => {
    const { error } = await db.auth.signOut();
    if (error) { feedback(adminMessage, "Não foi possível encerrar a sessão.", "error"); console.error(error); return; }
    dashboard.classList.add("hidden");
    mfaPanel.classList.add("hidden");
    loginPanel.classList.remove("hidden");
    adminMain.classList.add("login-layout");
    loginForm.reset();
    resetMfaPanel();
  });
  $("#refreshButton").addEventListener("click", loadDashboard);
  $("#filterDate").addEventListener("change", loadAppointments);
  $("#statusFilter").addEventListener("change", loadAppointments);
  let clientsCache = [];
  let activeClientRecord = null;
  $("#clientSearch").addEventListener("input", renderClients);
  $("#clientsTable").addEventListener("click", event => {
    const button = event.target.closest("[data-client-record]");
    if (!button) return;
    const client = clientsCache.find(c => String(c.id) === button.dataset.clientRecord);
    if (client) openClientRecord(client);
  });
  $("#closeClientRecord").addEventListener("click", () => $("#clientRecordDialog").close());
  $("#cancelClientRecord").addEventListener("click", () => $("#clientRecordDialog").close());
  $("#clientRecordDialog").addEventListener("close", () => {
    activeClientRecord = null;
    $("#clientRecordForm").reset();
    $("#clientRecordMessage").textContent = "";
    $("#clientRecordVisits").innerHTML = "";
  });
  $("#clientRecordForm").addEventListener("submit", saveClientRecord);

  async function loadDashboard() {
    feedback(adminMessage, "Atualizando dados...");
    const [{ data: appointments, error: aErr }, { data: clients, error: cErr }] = await Promise.all([
      db.from("consultas").select("id,status,data_consulta,horario,servico,clientes(nome,telefone,email)").order("data_consulta", { ascending: true }).order("horario", { ascending: true }),
      db.from("clientes").select("id,nome,telefone,email,data_nascimento,grau,fez_oculos,valor_oculos,observacoes,criado_em,consultas(id,data_consulta,horario,servico,status,compareceu,criado_em)").order("criado_em", { ascending: false })
    ]);
    if (aErr || cErr) { feedback(adminMessage, "Erro ao carregar dados. Verifique as permissões e atualizações do Supabase.", "error"); console.error(aErr || cErr); return; }
    clientsCache = clients || [];
    $("#statScheduled").textContent = appointments.filter(x => x.status === "Agendada").length;
    $("#statConfirmed").textContent = appointments.filter(x => x.status === "Confirmada").length;
    $("#statDone").textContent = appointments.filter(x => x.status === "Concluída").length;
    $("#statClients").textContent = clientsCache.length;
    window._diLaraAppointments = appointments || [];
    renderClients(); await loadAppointments(); feedback(adminMessage, "Dados atualizados.", "success");
  }
  function renderClients() {
    const q = $("#clientSearch").value.trim().toLocaleLowerCase("pt-BR");
    const rows = clientsCache.filter(c => `${c.nome} ${c.telefone} ${c.email || ""}`.toLocaleLowerCase("pt-BR").includes(q));
    $("#clientsTable").innerHTML = rows.length ? rows.map(c => {
      const bookings = (c.consultas || []).slice().sort((a, b) =>
        `${a.data_consulta} ${a.horario}`.localeCompare(`${b.data_consulta} ${b.horario}`)
      );
      if (!bookings.length) {
        const clientCells = `<td>${escapeHTML(c.nome)}</td><td>${escapeHTML(c.telefone)}</td><td><button type="button" class="button button-outline small-button" data-client-record="${escapeHTML(String(c.id))}" aria-label="Abrir ficha de ${escapeHTML(c.nome)}"><i data-lucide="clipboard-list"></i> Ficha</button></td>`;
        return `<tr>${clientCells}<td>—</td><td>—</td><td>—</td></tr>`;
      }
      const clientCells = `<td rowspan="${bookings.length}">${escapeHTML(c.nome)}</td><td rowspan="${bookings.length}">${escapeHTML(c.telefone)}</td><td rowspan="${bookings.length}"><button type="button" class="button button-outline small-button" data-client-record="${escapeHTML(String(c.id))}" aria-label="Abrir ficha de ${escapeHTML(c.nome)}"><i data-lucide="clipboard-list"></i> Ficha</button></td>`;
      return bookings.map((booking, index) => {
        const appointmentDate = booking.data_consulta
          ? new Date(`${booking.data_consulta}T12:00:00`).toLocaleDateString("pt-BR")
          : "—";
        const bookedAt = booking.criado_em
          ? new Date(booking.criado_em).toLocaleString("pt-BR")
          : "—";
        return `<tr>${index === 0 ? clientCells : ""}<td>${appointmentDate}</td><td>${escapeHTML(String(booking.horario || "").slice(0,5) || "—")}</td><td>${bookedAt}</td></tr>`;
      }).join("");
    }).join("") : '<tr><td colspan="6">Nenhum cliente encontrado.</td></tr>';
    if (window.lucide) lucide.createIcons();
  }
  function openClientRecord(client) {
    activeClientRecord = client;
    $("#clientRecordTitle").textContent = client.nome;
    $("#clientRecordContact").textContent = client.telefone;
    $("#recordBirthday").value = client.data_nascimento || "";
    const today = new Date();
    today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
    $("#recordBirthday").max = today.toISOString().slice(0, 10);
    $("#recordGlassesMade").value = client.fez_oculos == null ? "" : String(client.fez_oculos);
    $("#recordPrescription").value = client.grau || "";
    $("#recordGlassesValue").value = client.valor_oculos == null ? "" : String(client.valor_oculos);
    $("#recordNotes").value = client.observacoes || "";
    $("#clientRecordMessage").textContent = "";
    const bookings = (client.consultas || []).slice().sort((a, b) =>
      `${a.data_consulta} ${a.horario}`.localeCompare(`${b.data_consulta} ${b.horario}`)
    );
    $("#clientRecordVisits").innerHTML = bookings.length
      ? `<div class="client-visit-list">${bookings.map(booking => {
          const date = booking.data_consulta
            ? new Date(`${booking.data_consulta}T12:00:00`).toLocaleDateString("pt-BR")
            : "Data não informada";
          const attendance = booking.compareceu == null ? "" : String(booking.compareceu);
          return `<article class="client-visit">
            <div><h4>${date} · ${escapeHTML(String(booking.horario || "").slice(0,5))}</h4><p>${escapeHTML(booking.servico || "")} · ${escapeHTML(booking.status || "")}</p></div>
            <div class="form-group"><label for="attendance-${escapeHTML(String(booking.id))}">Compareceu?</label><select id="attendance-${escapeHTML(String(booking.id))}" data-attendance-id="${escapeHTML(String(booking.id))}"><option value="" ${attendance === "" ? "selected" : ""}>Não informado</option><option value="true" ${attendance === "true" ? "selected" : ""}>Sim</option><option value="false" ${attendance === "false" ? "selected" : ""}>Não</option></select></div>
          </article>`;
        }).join("")}</div>`
      : '<p class="empty-state">Este cliente ainda não possui consultas.</p>';
    $("#clientRecordDialog").showModal();
    if (window.lucide) lucide.createIcons();
  }
  async function saveClientRecord(event) {
    event.preventDefault();
    if (!activeClientRecord) return;
    const saveButton = $("#saveClientRecord");
    const birthday = $("#recordBirthday").value;
    const today = new Date();
    today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
    if (birthday && birthday > today.toISOString().slice(0, 10)) {
      feedback($("#clientRecordMessage"), "A data de aniversário não pode estar no futuro.", "error");
      return;
    }
    const amount = $("#recordGlassesValue").value;
    const value = amount === "" ? null : Number(amount);
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > 9999999.99)) {
      feedback($("#clientRecordMessage"), "Informe um valor válido, igual ou maior que zero.", "error");
      return;
    }
    const comparecimentos = [...$("#clientRecordVisits").querySelectorAll("[data-attendance-id]")].map(select => ({
      id: Number(select.dataset.attendanceId),
      compareceu: select.value === "" ? null : select.value === "true"
    }));
    saveButton.disabled = true;
    feedback($("#clientRecordMessage"), "Salvando ficha...");
    try {
      const { error } = await db.rpc("salvar_ficha_cliente", {
        p_cliente_id: activeClientRecord.id,
        p_data_nascimento: birthday || null,
        p_grau: $("#recordPrescription").value,
        p_fez_oculos: $("#recordGlassesMade").value === "" ? null : $("#recordGlassesMade").value === "true",
        p_valor_oculos: value,
        p_observacoes: $("#recordNotes").value,
        p_comparecimentos: comparecimentos
      });
      if (error) throw error;
      Object.assign(activeClientRecord, {
        data_nascimento: $("#recordBirthday").value || null,
        grau: $("#recordPrescription").value,
        fez_oculos: $("#recordGlassesMade").value === "" ? null : $("#recordGlassesMade").value === "true",
        valor_oculos: value,
        observacoes: $("#recordNotes").value
      });
      comparecimentos.forEach(item => {
        const booking = (activeClientRecord.consultas || []).find(visit => visit.id === item.id);
        if (booking) booking.compareceu = item.compareceu;
      });
      $("#clientRecordDialog").close();
      feedback(adminMessage, "Ficha do cliente salva no Supabase.", "success");
    } catch (error) {
      feedback($("#clientRecordMessage"), `Não foi possível salvar a ficha: ${error.message || "erro desconhecido"}.`, "error");
      console.error(error);
    } finally {
      saveButton.disabled = false;
    }
  }
  async function loadAppointments() {
    const date = $("#filterDate").value, status = $("#statusFilter").value;
    let query = db.from("consultas").select("id,status,data_consulta,horario,servico,clientes(nome,telefone,email)").order("horario", { ascending: true });
    if (date) query = query.eq("data_consulta", date);
    if (status) query = query.eq("status", status);
    const { data, error } = await query;
    if (error) { $("#appointmentsList").innerHTML = '<p class="empty-state">Não foi possível carregar a agenda.</p>'; console.error(error); return; }
    const list = $("#appointmentsList");
    if (!data?.length) { list.innerHTML = '<p class="empty-state">Nenhum agendamento encontrado para este filtro.</p>'; return; }
    list.innerHTML = data.map(a => {
      const client = a.clientes || {}, digits = (client.telefone || "").replace(/\D/g, "");
      const wa = digits ? `https://wa.me/55${digits}?text=${encodeURIComponent(`Olá, ${client.nome || ""}! Aqui é da Óticas Di Lara sobre seu atendimento.`)}` : "";
      return `<article class="appointment-card">
        <div class="appointment-card-main"><div class="appointment-date"><strong>${escapeHTML(String(a.horario).slice(0,5))}</strong><span>${new Date(a.data_consulta+"T12:00:00").toLocaleDateString("pt-BR")}</span></div>
        <div class="appointment-person"><h3>${escapeHTML(client.nome || "Cliente")}</h3><p>${escapeHTML(client.telefone || "")} · ${escapeHTML(a.servico || "")}</p><span class="status-pill status-${statusClass(a.status)}">${escapeHTML(a.status)}</span></div></div>
        <div class="appointment-actions"><select aria-label="Alterar status" data-status-id="${a.id}">${["Agendada","Confirmada","Concluída","Cancelada"].map(s => `<option ${a.status===s?"selected":""}>${s}</option>`).join("")}</select>${wa ? `<a class="mini-link" target="_blank" rel="noopener" href="${wa}">WhatsApp</a>` : ""}</div>
      </article>`;
    }).join("");
    list.querySelectorAll("[data-status-id]").forEach(sel => sel.addEventListener("change", async () => {
      const id = Number(sel.dataset.statusId), status = sel.value;
      sel.disabled = true;
      const { error } = await db.from("consultas").update({ status }).eq("id", id);
      sel.disabled = false;
      if (error) { feedback(adminMessage, "Não foi possível atualizar o status.", "error"); console.error(error); await loadAppointments(); return; }
      feedback(adminMessage, `Agendamento atualizado: ${status}.`, "success"); await loadDashboard();
    }));
  }
  function statusClass(s) { return ({ "Agendada":"scheduled", "Confirmada":"confirmed", "Concluída":"done", "Cancelada":"cancelled" })[s] || "scheduled"; }
  function escapeHTML(value) { return String(value).replace(/[&<>"']/g, ch => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" })[ch]); }
  if (db) continueAuthentication().catch(error => {
    feedback(mfaPanel.classList.contains("hidden") ? loginMessage : mfaMessage, "Não foi possível validar a sessão. Entre novamente.", "error");
    console.error(error);
  });
});
