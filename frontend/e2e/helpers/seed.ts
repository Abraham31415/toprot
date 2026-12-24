import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ANON_KEY, SEED_FILE, SERVICE_KEY, SUPABASE_URL, TEST_PASSWORD, type Viewport } from "./env";

/** What the setup step created, shared with the specs through e2e/.auth/seed.json. */
export type Seed = {
  email: string;
  userId: string;
  /** A cross-sectional study with a saved questionnaire. */
  studyId: string;
  questionnaireTitle: string;
  /** A systematic review with no references yet. */
  reviewId: string;
};

/** The data made for one screen size's account. */
export function readSeed(viewport: string): Seed {
  const all = JSON.parse(readFileSync(SEED_FILE, "utf8")) as Partial<Record<Viewport, Seed>>;
  const seed = all[viewport as Viewport];
  if (!seed) throw new Error(`No seed data for "${viewport}". Run the setup project first.`);
  return seed;
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

export function adminClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SERVICE_KEY, noSession);
}

/** A confirmed researcher account, made directly through the Auth admin API. */
export async function createResearcher(email: string, fullName = "E2E Researcher"): Promise<string> {
  const { data, error } = await adminClient().auth.admin.createUser({
    email, password: TEST_PASSWORD, email_confirm: true, user_metadata: { role: "student", full_name: fullName },
  });
  if (error || !data.user) throw new Error(`Could not create the test account: ${error?.message}`);
  return data.user.id;
}

/** A client signed in as that account, so seeding goes through the same access rules as the app. */
export async function signedInClient(email: string): Promise<SupabaseClient> {
  const client = createClient(SUPABASE_URL, ANON_KEY, noSession);
  const { error } = await client.auth.signInWithPassword({ email, password: TEST_PASSWORD });
  if (error) throw new Error(`Could not sign in the test account: ${error.message}`);
  return client;
}

/** The rows createStudyRecord (src/lib/protocol/create-study.ts) writes for a project with no stage set. */
export async function createProject(client: SupabaseClient, ownerId: string, title: string, studyDesign: string): Promise<string> {
  const { data: study, error } = await client.from("studies").insert({ owner_id: ownerId, title }).select("id").single();
  if (error || !study) throw new Error(`Could not create a project: ${error?.message}`);
  const v = await client.from("protocol_versions").insert({ study_id: study.id, version_number: 1, status: "draft", study_title: title, study_design: studyDesign });
  if (v.error) throw new Error(`Could not create the protocol: ${v.error.message}`);
  return study.id as string;
}

/** A two-question questionnaire saved to the project, as the Questionnaire Builder's "Save version" does. */
export async function saveQuestionnaire(client: SupabaseClient, studyId: string, title: string): Promise<void> {
  const rows = [
    { section: "", text: "Age in years", type: "integer", options: "", required: "yes", unit: "years", min: "0", max: "120" },
    { section: "", text: "Wears glasses", type: "yesno", options: "", required: "yes", unit: "" },
  ];
  const { data: versions } = await client.from("protocol_versions").select("id").eq("study_id", studyId).limit(1);
  const { error } = await client.rpc("save_study_questionnaire", {
    p_study: studyId, p_questionnaire: null, p_title: title, p_definition: { v: 1, title, language: "", rows },
    p_question_count: 2, p_protocol_version: versions?.[0]?.id ?? null, p_variable_slugs: ["q1_age_in_years", "q2_wears_glasses"], p_note: "",
  });
  if (error) throw new Error(`Could not save the questionnaire: ${error.message}`);
}

/**
 * A Pro subscription for the test account (written with the service key, as the payment webhook would), so the tests reach
 * methods that need Pro, such as the meta-analysis. Nothing is charged: no payment provider is involved.
 */
export async function makePro(userId: string): Promise<void> {
  const { error } = await adminClient().from("ai_subscriptions").insert({
    user_id: userId, plan: "pro", status: "active", provider: "dodo", provider_subscription_id: `e2e_${userId.slice(0, 8)}`,
    current_period_start: new Date(Date.now() - 86_400_000).toISOString(), current_period_end: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  });
  if (error) throw new Error(`Could not give the test account a Pro plan: ${error.message}`);
}
