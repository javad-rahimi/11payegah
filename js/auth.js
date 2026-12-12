/* Classroom admin authentication. Credentials are verified by Supabase Auth.
   The username is mapped to the existing Auth email created for the manager. */
(() => {
  const config = window.CLASSROOM_CONFIG || {};
  const clientFactory = window.supabase?.createClient;
  if (!clientFactory || !config.supabaseUrl || !config.publishableKey) {
    console.error("Supabase client configuration is missing.");
    return;
  }

  window.classroomSupabase = clientFactory(config.supabaseUrl, config.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  const ADMIN_USERNAME = "mmdmd999";
  const ADMIN_AUTH_EMAIL = "mohammad.javad.rahimi.x@gmail.com";

  window.ClassroomAdminAuth = {
    async signIn(username, password) {
      if (String(username).trim() !== ADMIN_USERNAME) {
        throw new Error("نام کاربری یا رمز عبور اشتباه است.");
      }
      const { data, error } = await window.classroomSupabase.auth.signInWithPassword({
        email: ADMIN_AUTH_EMAIL,
        password
      });
      if (error) throw new Error("ورود ناموفق بود. نام کاربری و رمز عبور را بررسی کن.");
      return data;
    },
    async signOut() {
      const { error } = await window.classroomSupabase.auth.signOut();
      if (error) throw error;
    },
    async getSession() {
      const { data, error } = await window.classroomSupabase.auth.getSession();
      if (error) throw error;
      return data.session;
    },
    async verifyAdmin() {
      const session = await this.getSession();
      if (!session) return false;
      const { data, error } = await window.classroomSupabase.rpc("is_admin");
      if (error) {
        console.error("Admin verification failed:", error);
        return false;
      }
      return data === true;
    }
  };
})();
