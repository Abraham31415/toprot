import type { Metadata } from "next";
import { RegisterForm } from "./register-form";
import { AuthLayout } from "@/components/auth/auth-layout";
import { safeNext } from "@/lib/collab/next-path";

export const metadata: Metadata = { title: "Create your account", robots: { index: false } };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  return (
    <AuthLayout
      title="Create your account"
      subtitle="Free to start. No card needed."
      switchLink={{ prompt: "Already have an account?", label: "Log in", href: next ? `/login?next=${encodeURIComponent(next)}` : "/login" }}
    >
      <RegisterForm next={next} />
    </AuthLayout>
  );
}
