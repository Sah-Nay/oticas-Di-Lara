/*
 * Supabase — Óticas Di Lara
 * Use somente a chave publishable no navegador.
 * Nunca coloque uma secret/service_role key neste arquivo.
 */
window.DI_LARA_CONFIG = {
  SUPABASE_URL: "https://fpcmfobwexevvdkyuzkl.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_KIlB5gU-cPLwsDyMIV-3Jw_qmgI5-wJ",
  STAFF_LOGIN_DOMAIN: "login.otikadilara.com"
};

(() => {
  const cfg = window.DI_LARA_CONFIG;
  const configured =
    /^https:\/\/[^/]+\.supabase\.co$/.test(cfg.SUPABASE_URL) &&
    /^sb_publishable_/.test(cfg.SUPABASE_ANON_KEY);

  if (!window.supabase?.createClient) {
    console.error("Biblioteca Supabase JS não foi carregada.");
    return;
  }
  if (!configured) {
    console.warn("Confira SUPABASE_URL e SUPABASE_ANON_KEY em config.js.");
    return;
  }

  try {
    window.diLaraSupabase = window.supabase.createClient(
      cfg.SUPABASE_URL,
      cfg.SUPABASE_ANON_KEY,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      }
    );
    console.info("Supabase inicializado para Óticas Di Lara.");
  } catch (error) {
    console.error("Não foi possível inicializar o Supabase:", error);
  }
})();
