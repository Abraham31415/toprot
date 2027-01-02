/** Whether someone is signed in, in the browser. The sign-in code loads only when this is called, so public pages stay light. */
export async function hasSession(): Promise<boolean> {
  try {
    const { createClient } = await import("@/lib/supabase/client");
    const { data } = await createClient().auth.getSession();
    return !!data.session;
  } catch {
    return false;
  }
}
