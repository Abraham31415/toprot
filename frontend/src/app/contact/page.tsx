import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, Mail, Share2 } from "lucide-react";
import { Card } from "@/components/ds/card";
import { IconWrapper } from "@/components/ds/icons";
import { buttonClass } from "@/components/ds/button";
import { Container, PageHeading, PageShell } from "@/components/marketing/ui";
import { SocialLinks } from "@/components/marketing/social-links";
import { CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Contact",
  description: "How to contact the ToProt team.",
  alternates: { canonical: "/contact" },
};

const HELP = [
  { href: "/how-it-works", label: "How it works" },
  { href: "/pricing", label: "Plans and pricing" },
  { href: "/privacy", label: "Privacy policy" },
  { href: "/terms", label: "Terms of service" },
];

export default function ContactPage() {
  return (
    <PageShell>
      <PageHeading eyebrow="Contact" title="Get in touch" lead="Questions, feedback, billing or a privacy request? Write to the ToProt team." />
      <Container className="pb-20">
        <div className="grid max-w-4xl gap-5 md:grid-cols-2">
          <Card padding="lg" className="flex flex-col gap-4">
            <IconWrapper icon={Mail} />
            <div>
              <h2 className="type-card">Email</h2>
              <p className="type-body mt-1">For questions, feedback, billing and privacy requests.</p>
            </div>
            {CONTACT_EMAIL ? (
              <>
                <p className="break-all text-base font-medium text-ink">{CONTACT_EMAIL}</p>
                <a href={`mailto:${CONTACT_EMAIL}`} className={buttonClass("primary", "md", "mt-auto w-full sm:w-auto sm:self-start")}>
                  <Mail className="h-4 w-4" aria-hidden="true" /> Send an email
                </a>
              </>
            ) : (
              <p className="type-body">A public address has not been published yet. Please reach the team through the channel where you were given access to ToProt.</p>
            )}
          </Card>

          <Card padding="lg" className="flex flex-col gap-4">
            <IconWrapper icon={BookOpen} tone="teal" />
            <div>
              <h2 className="type-card">Help and policies</h2>
              <p className="type-body mt-1">Many answers are already written down.</p>
            </div>
            <ul className="divide-y divide-line border-y border-line">
              {HELP.map((h) => (
                <li key={h.href}>
                  <Link href={h.href} className="flex items-center justify-between py-3 text-sm font-medium text-ink hover:text-primary">
                    {h.label}
                    <ArrowRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>

          <Card padding="lg" className="flex flex-col gap-4 md:col-span-2">
            <div className="flex items-center gap-3">
              <IconWrapper icon={Share2} tone="navy" />
              <h2 className="type-card">Follow ToProt</h2>
            </div>
            <SocialLinks labelled />
          </Card>
        </div>
      </Container>
    </PageShell>
  );
}
