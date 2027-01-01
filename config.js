/*
 * Configuração do Supabase — Óticas Di Lara
 * Chave publishable destinada ao navegador. Nunca use service_role/secret aqui.
 */
window.DI_LARA_CONFIG = {
  SUPABASE_URL: "https://fpcmfobwexevvdkyuzkl.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_KIlB5gU-cPLwsDyMIV-3Jw_qmgI5-wJ",
  STAFF_LOGIN_DOMAIN: "login.otikadilara.com"
};

(() => {
  const cfg = window.DI_LARA_CONFIG;
  if (!window.supabase || typeof window.supabase.createClient !== "function") {
    console.error("Supabase JS não carregou. Verifique sua conexão com a internet/CDN.");
    return;
  }
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY ||
      cfg.SUPABASE_URL.includes("COLOQUE_AQUI") ||
      cfg.SUPABASE_ANON_KEY.includes("COLOQUE_AQUI")) {
    console.error("Configure SUPABASE_URL e SUPABASE_ANON_KEY em config.js.");
    return;
  }
  window.diLaraSupabase = window.supabase.createClient(
    cfg.SUPABASE_URL,
    cfg.SUPABASE_ANON_KEY,
    { auth: { storage: window.sessionStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }
  );
  console.info("Conexão Supabase inicializada.");
})();
