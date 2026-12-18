document.addEventListener("DOMContentLoaded", () => {
  if (window.lucide) lucide.createIcons();
  const $ = (selector) => document.querySelector(selector);
  const menuToggle = $("#menuToggle"), nav = $("#nav");
  if (menuToggle && nav) {
    menuToggle.addEventListener("click", () => {
      const opened = nav.classList.toggle("open");
      menuToggle.setAttribute("aria-expanded", String(opened));
      menuToggle.innerHTML = opened ? '<i data-lucide="x"></i>' : '<i data-lucide="menu"></i>';
      if (window.lucide) lucide.createIcons();
    });
    nav.querySelectorAll("a").forEach(a => a.addEventListener("click", () => {
      nav.classList.remove("open"); menuToggle.setAttribute("aria-expanded", "false");
      menuToggle.innerHTML = '<i data-lucide="menu"></i>'; if (window.lucide) lucide.createIcons();
    }));
  }

  // Carrossel com pausa quando a aba não está visível.
  const slides = [...document.querySelectorAll(".hero-slide")];
  const dots = [...document.querySelectorAll(".hero-indicator button")];
  let current = 0, timer;
  function showSlide(index) {
    if (!slides.length) return;
    slides[current].classList.remove("active"); dots[current]?.classList.remove("active");
    current = index; slides[current].classList.add("active"); dots[current]?.classList.add("active");
  }
  function startCarousel() {
    clearInterval(timer);
    if (slides.length > 1) timer = setInterval(() => showSlide((current + 1) % slides.length), 5500);
  }
  dots.forEach((dot, i) => dot.addEventListener("click", () => { showSlide(i); startCarousel(); }));
  document.addEventListener("visibilitychange", () => document.hidden ? clearInterval(timer) : startCarousel());
  startCarousel();

  const form = $("#bookingForm");
  if (!form) return;
  const dateInput = $("#date"), timeSelect = $("#time"), phoneInput = $("#phone");
  const message = $("#formMessage"), submit = form.querySelector('[type="submit"]');
  const db = window.diLaraSupabase;
  const todayLocal = () => {
    const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  };
  const nextWednesday = (date) => {
    const d = new Date(date + "T12:00:00");
    d.setDate(d.getDate() + ((3 - d.getDay() + 7) % 7));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  dateInput.min = nextWednesday(todayLocal());
  dateInput.step = "7";

  phoneInput.addEventListener("input", () => {
    let n = phoneInput.value.replace(/\D/g, "").slice(0, 11);
    if (n.length > 10) n = n.replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3");
    else if (n.length > 6) n = n.replace(/^(\d{2})(\d{4})(\d{0,4})$/, "($1) $2-$3");
    else if (n.length > 2) n = n.replace(/^(\d{2})(\d+)$/, "($1) $2");
    phoneInput.value = n;
  });

  async function loadAvailableTimes() {
    timeSelect.innerHTML = '<option value="">Carregando horários...</option>';
    if (!dateInput.value) { timeSelect.innerHTML = '<option value="">Escolha uma data primeiro</option>'; return; }
    const chosen = new Date(dateInput.value + "T12:00:00");
    if (chosen.getDay() !== 3) {
      timeSelect.innerHTML = '<option value="">Atendimento somente às quartas-feiras</option>';
      message.textContent = "Os atendimentos estão disponíveis somente às quartas-feiras.";
      return;
    }
    if (dateInput.value < todayLocal()) { timeSelect.innerHTML = '<option value="">Data inválida</option>'; return; }
    if (!db || !window.DI_LARA_CONFIG || window.DI_LARA_CONFIG.SUPABASE_URL.includes("COLOQUE_AQUI")) {
      timeSelect.innerHTML = '<option value="">Configure o Supabase primeiro</option>'; return;
    }
    const { data, error } = await db.rpc("horarios_ocupados", { p_data: dateInput.value });
    if (error) { timeSelect.innerHTML = '<option value="">Não foi possível carregar</option>'; message.textContent = "Não foi possível consultar os horários. Tente novamente."; return; }
    const occupied = new Set((data || []).map(x => String(x.horario).slice(0,5)));
    const all = ["17:00","17:20","17:40","18:00","18:20","18:40","19:00"];
    const available = all.filter(t => !occupied.has(t));
    timeSelect.innerHTML = '<option value="">Selecione um horário</option>' + available.map(t => `<option value="${t}">${t}</option>`).join("");
    if (!available.length) timeSelect.innerHTML = '<option value="">Sem horários disponíveis nesta data</option>';
  }
  dateInput.addEventListener("change", loadAvailableTimes);

  form.addEventListener("submit", async (event) => {
    event.preventDefault(); message.textContent = "";
    const name = $("#name").value.trim(), phone = phoneInput.value.trim();
    const email = $("#email").value.trim() || null, date = dateInput.value;
    const time = timeSelect.value, service = $("#service").value;
    if (phone.replace(/\D/g, "").length < 10) { message.textContent = "Informe um telefone válido."; message.className = "form-message error"; return; }
    if (!date || date < todayLocal()) { message.textContent = "Escolha uma data válida."; message.className = "form-message error"; return; }
    if (new Date(date + "T12:00:00").getDay() !== 3) { message.textContent = "Os atendimentos estão disponíveis somente às quartas-feiras."; message.className = "form-message error"; return; }
    if (!time) { message.textContent = "Escolha um horário disponível."; message.className = "form-message error"; return; }
    if (!db || !window.DI_LARA_CONFIG || window.DI_LARA_CONFIG.SUPABASE_URL.includes("COLOQUE_AQUI")) {
      message.textContent = "O sistema ainda não foi configurado. Entre em contato com a ótica."; message.className = "form-message error"; return;
    }
    submit.disabled = true; submit.textContent = "Enviando...";
    try {
      const { data, error } = await db.rpc("agendar_consulta", {
        p_nome: name, p_telefone: phone, p_email: email, p_data: date, p_horario: time, p_servico: service
      });
      if (error) throw error;
      if (!data?.sucesso) throw new Error(data?.mensagem || "Não foi possível registrar.");
      message.textContent = "Solicitação registrada! A equipe da Óticas Di Lara entrará em contato para confirmar.";
      message.className = "form-message success"; form.reset(); dateInput.min = nextWednesday(todayLocal()); timeSelect.innerHTML = '<option value="">Escolha uma data primeiro</option>';
    } catch (err) {
      console.error(err);
      message.textContent = err.message?.includes("horário") ? "Este horário acabou de ser reservado. Escolha outro." : "Não foi possível concluir a solicitação. Tente outro horário ou entre em contato.";
      message.className = "form-message error"; await loadAvailableTimes();
    } finally { submit.disabled = false; submit.innerHTML = 'Enviar solicitação <i data-lucide="arrow-right"></i>'; if (window.lucide) lucide.createIcons(); }
  });
  $("#year").textContent = new Date().getFullYear();
});
