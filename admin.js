document.addEventListener("DOMContentLoaded", () => {
  if (window.lucide) lucide.createIcons();
  const $ = s => document.querySelector(s);
  const loginPanel = $("#loginPanel"), dashboard = $("#dashboard"), loginForm = $("#loginForm");
  const loginMessage = $("#loginMessage"), adminMessage = $("#adminMessage");
  const db = window.diLaraSupabase;
  $("#adminYear").textContent = new Date().getFullYear();
  $("#filterDate").value = new Date().toISOString().slice(0,10);

  function feedback(el, text, type="") { el.textContent = text; el.className = type ? `form-message ${type}` : "form-message"; }
  function technicalEmail(id) {
    const clean = id.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
    return `${clean}@${window.DI_LARA_CONFIG.STAFF_LOGIN_DOMAIN}`;
  }
  async function verifyStaff() {
    const { data: { user } } = await db.auth.getUser();
    if (!user) return false;
    const { data, error } = await db.from("profissionais").select("id_profissional,nome,ativo").eq("auth_user_id", user.id).eq("ativo", true).maybeSingle();
    if (error || !data) { await db.auth.signOut(); return false; }
    loginPanel.classList.add("hidden"); dashboard.classList.remove("hidden");
    $("#welcomeText").textContent = `Olá, ${data.nome}. Seu acesso está ativo (${data.id_profissional}).`;
    await loadDashboard(); return true;
  }
  loginForm.addEventListener("submit", async e => {
    e.preventDefault(); feedback(loginMessage, "");
    if (!db || window.DI_LARA_CONFIG.SUPABASE_URL.includes("COLOQUE_AQUI")) { feedback(loginMessage, "Configure o Supabase em config.js.", "error"); return; }
    const id = $("#professionalId").value.trim(), password = $("#password").value;
    const button = loginForm.querySelector("button"); button.disabled = true; button.textContent = "Verificando...";
    try {
      const { error } = await db.auth.signInWithPassword({ email: technicalEmail(id), password });
      if (error) throw error;
      if (!(await verifyStaff())) throw new Error("Este usuário não está cadastrado como profissional ativo.");
    } catch (err) { feedback(loginMessage, "Não foi possível entrar. Confira o ID, a senha e a autorização do profissional.", "error"); console.error(err); }
    finally { button.disabled = false; button.innerHTML = 'Entrar no painel <i data-lucide="log-in"></i>'; if (window.lucide) lucide.createIcons(); }
  });
  $("#logoutButton").addEventListener("click", async () => { await db.auth.signOut(); dashboard.classList.add("hidden"); loginPanel.classList.remove("hidden"); loginForm.reset(); });
  $("#refreshButton").addEventListener("click", loadDashboard);
  $("#filterDate").addEventListener("change", loadAppointments);
  $("#statusFilter").addEventListener("change", loadAppointments);
  let clientsCache = [];
  $("#clientSearch").addEventListener("input", renderClients);

  async function loadDashboard() {
    feedback(adminMessage, "Atualizando dados...");
    const [{ data: appointments, error: aErr }, { data: clients, error: cErr }] = await Promise.all([
      db.from("consultas").select("id,status,data_consulta,horario,servico,clientes(nome,telefone,email)").order("data_consulta", { ascending: true }).order("horario", { ascending: true }),
      db.from("clientes").select("id,nome,telefone,email,criado_em,consultas(data_consulta,horario,criado_em)").order("criado_em", { ascending: false })
    ]);
    if (aErr || cErr) { feedback(adminMessage, "Erro ao carregar dados. Verifique as políticas RLS.", "error"); console.error(aErr || cErr); return; }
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
      const clientCells = `<td>${escapeHTML(c.nome)}</td><td>${escapeHTML(c.telefone)}</td><td>${escapeHTML(c.email || "—")}</td>`;
      if (!bookings.length) return `<tr>${clientCells}<td>—</td><td>—</td><td>—</td></tr>`;
      return bookings.map(booking => {
        const appointmentDate = booking.data_consulta
          ? new Date(`${booking.data_consulta}T12:00:00`).toLocaleDateString("pt-BR")
          : "—";
        const bookedAt = booking.criado_em
          ? new Date(booking.criado_em).toLocaleString("pt-BR")
          : "—";
        return `<tr>${clientCells}<td>${appointmentDate}</td><td>${escapeHTML(String(booking.horario || "").slice(0,5) || "—")}</td><td>${bookedAt}</td></tr>`;
      }).join("");
    }).join("") : '<tr><td colspan="6">Nenhum cliente encontrado.</td></tr>';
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
  if (db) db.auth.getSession().then(({ data }) => { if (data.session) verifyStaff(); });
});
