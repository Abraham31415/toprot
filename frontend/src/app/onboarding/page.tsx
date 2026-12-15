import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { OnboardingForm } from "./onboarding-form";
import { AuthLayout } from "@/components/auth/auth-layout";
import { safeNext } from "@/lib/collab/next-path";

export const metadata: Metadata = { title: "Choose your account type", robots: { index: false } };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const profile = await getCurrentProfile();

  if (!profile) redirect("/login");
  if (profile.role) redirect(next ?? (profile.role === "supervisor" ? "/supervisor" : "/dashboard"));

  return (
    <AuthLayout title="One more step" subtitle="Choose how you will use ToProt. This cannot be changed later.">
      <OnboardingForm next={next} />
    </AuthLayout>
  );
}
