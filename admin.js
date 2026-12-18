document.addEventListener("DOMContentLoaded", () => {
  if (window.lucide) lucide.createIcons();

  const $ = (selector) => document.querySelector(selector);
  const loginPanel = $("#loginPanel");
  const dashboard = $("#dashboard");
  const loginForm = $("#loginForm");
  const loginMessage = $("#loginMessage");
  const adminMessage = $("#adminMessage");
  const db = window.diLaraSupabase;

  $("#adminYear").textContent = new Date().getFullYear();
  $("#filterDate").value = todayLocal();

  function todayLocal() {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  }

  function feedback(element, message, type = "") {
    element.textContent = message;
    element.className = type ? `form-message ${type}` : "form-message";
  }

  // O ID é convertido no mesmo e-mail técnico usado no SQL:
  // Cassia -> cassia@login.otikadilara.com
  // Fun02  -> fun02@login.otikadilara.com
  function technicalEmail(id) {
    const clean = id.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
    if (!clean) throw new Error("Informe seu ID profissional.");
    return `${clean}@${window.DI_LARA_CONFIG.STAFF_LOGIN_DOMAIN}`;
  }

  function showLogin() {
    dashboard.classList.add("hidden");
    loginPanel.classList.remove("hidden");
  }

  async function verifyStaff() {
    if (!db) return false;

    const { data: userData, error: userError } = await db.auth.getUser();
    if (userError || !userData?.user) return false;

    const { data: staff, error } = await db
      .from("profissionais")
      .select("id_profissional,nome,ativo")
      .eq("auth_user_id", userData.user.id)
      .eq("ativo", true)
      .maybeSingle();

    if (error) {
      console.error("Falha ao validar profissional:", error);
      feedback(loginMessage, "Não foi possível validar seu cadastro. Confira as políticas e permissões no Supabase.", "error");
      return false;
    }

    if (!staff) {
      await db.auth.signOut();
      feedback(loginMessage, "A conta entrou no Auth, mas não está vinculada a um profissional ativo.", "error");
      return false;
    }

    loginPanel.classList.add("hidden");
    dashboard.classList.remove("hidden");
    $("#welcomeText").textContent = `Olá, ${staff.nome}. Seu acesso está ativo (${staff.id_profissional}).`;
    await loadDashboard();
    return true;
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    feedback(loginMessage, "");

    if (!db) {
      feedback(loginMessage, "Configure a URL e a chave pública do Supabase em config.js antes de entrar.", "error");
      return;
    }

    let email;
    try {
      email = technicalEmail($("#professionalId").value);
    } catch (error) {
      feedback(loginMessage, error.message, "error");
      return;
    }

    const password = $("#password").value;
    const button = loginForm.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = "Verificando...";

    try {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;

      const valid = await verifyStaff();
      if (!valid && !loginMessage.textContent) {
        feedback(loginMessage, "A conta não possui vínculo ativo na tabela profissionais.", "error");
      }
    } catch (error) {
      console.error("Erro de login:", error);
      feedback(loginMessage, "Não foi possível entrar. Confira o ID, a senha e se o e-mail técnico existe em Authentication > Users.", "error");
    } finally {
      button.disabled = false;
      button.innerHTML = 'Entrar no painel <i data-lucide="log-in"></i>';
      if (window.lucide) lucide.createIcons();
    }
  });

  $("#logoutButton").addEventListener("click", async () => {
    if (db) await db.auth.signOut();
    loginForm.reset();
    showLogin();
    feedback(loginMessage, "Você saiu do painel.");
  });

  $("#refreshButton").addEventListener("click", loadDashboard);
  $("#filterDate").addEventListener("change", loadAppointments);
  $("#statusFilter").addEventListener("change", loadAppointments);

  let clientsCache = [];
  $("#clientSearch").addEventListener("input", renderClients);

  async function loadDashboard() {
    if (!db) return;
    feedback(adminMessage, "Atualizando dados...");

    const [appointmentsResult, clientsResult] = await Promise.all([
      db.from("consultas")
        .select("id,status,data_consulta,horario,servico,clientes(nome,telefone,email)")
        .order("data_consulta", { ascending: true })
        .order("horario", { ascending: true }),
      db.from("clientes")
        .select("id,nome,telefone,email,criado_em")
        .order("criado_em", { ascending: false })
    ]);

    if (appointmentsResult.error || clientsResult.error) {
      const error = appointmentsResult.error || clientsResult.error;
      console.error("Erro ao carregar painel:", error);
      feedback(adminMessage, "Erro ao carregar dados. Verifique RLS, permissões e o relacionamento consultas.cliente_id -> clientes.id.", "error");
      return;
    }

    const appointments = appointmentsResult.data || [];
    clientsCache = clientsResult.data || [];

    $("#statScheduled").textContent = appointments.filter(x => x.status === "Agendada").length;
    $("#statConfirmed").textContent = appointments.filter(x => x.status === "Confirmada").length;
    $("#statDone").textContent = appointments.filter(x => x.status === "Concluída").length;
    $("#statClients").textContent = clientsCache.length;

    renderClients();
    await loadAppointments();
    feedback(adminMessage, "Dados atualizados.", "success");
  }

  function renderClients() {
    const query = $("#clientSearch").value.trim().toLocaleLowerCase("pt-BR");
    const rows = clientsCache.filter(client =>
      `${client.nome} ${client.telefone} ${client.email || ""}`.toLocaleLowerCase("pt-BR").includes(query)
    );

    $("#clientsTable").innerHTML = rows.length
      ? rows.map(client => `<tr>
          <td>${escapeHTML(client.nome)}</td>
          <td>${escapeHTML(client.telefone)}</td>
          <td>${escapeHTML(client.email || "—")}</td>
          <td>${client.criado_em ? new Date(client.criado_em).toLocaleDateString("pt-BR") : "—"}</td>
        </tr>`).join("")
      : '<tr><td colspan="4">Nenhum cliente encontrado.</td></tr>';
  }

  async function loadAppointments() {
    if (!db) return;

    const date = $("#filterDate").value;
    const status = $("#statusFilter").value;

    let query = db.from("consultas")
      .select("id,status,data_consulta,horario,servico,clientes(nome,telefone,email)")
      .order("data_consulta", { ascending: true })
      .order("horario", { ascending: true });

    if (date) query = query.eq("data_consulta", date);
    if (status) query = query.eq("status", status);

    const { data, error } = await query;
    if (error) {
      $("#appointmentsList").innerHTML = '<p class="empty-state">Não foi possível carregar a agenda.</p>';
      console.error("Erro ao consultar agenda:", error);
      return;
    }

    const list = $("#appointmentsList");
    if (!data?.length) {
      list.innerHTML = '<p class="empty-state">Nenhum agendamento encontrado para este filtro.</p>';
      return;
    }

    list.innerHTML = data.map(appointment => {
      const client = appointment.clientes || {};
      const digits = (client.telefone || "").replace(/\D/g, "");
      const whatsappNumber = digits.startsWith("55") ? digits : `55${digits}`;
      const whatsappUrl = digits
        ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(`Olá, ${client.nome || ""}! Aqui é da Óticas Di Lara sobre seu atendimento.`)}`
        : "";

      return `<article class="appointment-card">
        <div class="appointment-card-main">
          <div class="appointment-date">
            <strong>${escapeHTML(String(appointment.horario).slice(0, 5))}</strong>
            <span>${new Date(appointment.data_consulta + "T12:00:00").toLocaleDateString("pt-BR")}</span>
          </div>
          <div class="appointment-person">
            <h3>${escapeHTML(client.nome || "Cliente")}</h3>
            <p>${escapeHTML(client.telefone || "")} · ${escapeHTML(appointment.servico || "")}</p>
            <span class="status-pill status-${statusClass(appointment.status)}">${escapeHTML(appointment.status)}</span>
          </div>
        </div>
        <div class="appointment-actions">
          <select aria-label="Alterar status" data-status-id="${appointment.id}">
            ${["Agendada", "Confirmada", "Concluída", "Cancelada"].map(value =>
              `<option value="${value}" ${appointment.status === value ? "selected" : ""}>${value}</option>`
            ).join("")}
          </select>
          ${whatsappUrl ? `<a class="mini-link" target="_blank" rel="noopener noreferrer" href="${whatsappUrl}">WhatsApp</a>` : ""}
        </div>
      </article>`;
    }).join("");

    list.querySelectorAll("[data-status-id]").forEach(select => {
      select.addEventListener("change", async () => {
        const id = Number(select.dataset.statusId);
        const newStatus = select.value;
        select.disabled = true;

        const { error: updateError } = await db
          .from("consultas")
          .update({ status: newStatus })
          .eq("id", id);

        select.disabled = false;
        if (updateError) {
          console.error("Erro ao atualizar status:", updateError);
          feedback(adminMessage, "Não foi possível atualizar. Verifique a política UPDATE da tabela consultas.", "error");
          await loadAppointments();
          return;
        }

        feedback(adminMessage, `Agendamento atualizado: ${newStatus}.`, "success");
        await loadDashboard();
      });
    });
  }

  function statusClass(status) {
    return {
      "Agendada": "scheduled",
      "Confirmada": "confirmed",
      "Concluída": "done",
      "Cancelada": "cancelled"
    }[status] || "scheduled";
  }

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  if (!db) {
    feedback(loginMessage, "O Supabase ainda não foi configurado. Preencha config.js.", "error");
    return;
  }

  db.auth.getSession().then(async ({ data, error }) => {
    if (error) {
      console.error("Erro ao recuperar sessão:", error);
      return;
    }
    if (data.session) await verifyStaff();
  });
});
