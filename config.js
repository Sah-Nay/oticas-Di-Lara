// Configure com os dados públicos do seu projeto Supabase.
// Use somente a chave publishable/anon. NUNCA coloque service_role ou secret aqui.
window.DI_LARA_CONFIG = {
    SUPABASE_URL: "COLOQUE_AQUI_A_URL_DO_PROJETO",
    SUPABASE_ANON_KEY: "COLOQUE_AQUI_A_CHAVE_PUBLICA",
    // O login usa um e-mail técnico derivado do ID profissional.
    // Crie no Supabase Auth o usuário PROF001@login.otikadilara.com, por exemplo.
    STAFF_LOGIN_DOMAIN: "login.otikadilara.com"
};

window.diLaraSupabase = window.supabase.createClient(
    window.DI_LARA_CONFIG.SUPABASE_URL,
    window.DI_LARA_CONFIG.SUPABASE_ANON_KEY
);
