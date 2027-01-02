import type { Metadata } from "next";
import { PageHeading, PageShell, Prose } from "@/components/marketing/ui";
import { LEGAL_LAST_UPDATED } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What data ToProt stores, which services process it, and how to ask for deletion.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <PageShell>
      <PageHeading
        eyebrow="Legal"
        title="Privacy Policy"
        lead={`Last updated ${LEGAL_LAST_UPDATED}. This describes current practice and will change as the service develops.`}
      />
      <Prose>
        <h2>What we store</h2>
        <ul>
          <li>Account details: name, email address, role and institution you provide, and sign-in information.</li>
          <li>Your projects: protocols, variables, references, PDFs, documents, manuscripts, milestones and deviation logs, questionnaires, the responses you collect, and Data Studio datasets and results.</li>
          <li>Who you work with: the people you add to a project or team, and the data collectors you invite.</li>
          <li>AI usage records: when you used AI features, which model, and how many credits were used.</li>
          <li>Usage records: counts and dates of what you do in ToProt (for example how many projects, references or forms you have, and when you last did something), your payments and credits, and how close you are to your plan&apos;s limits.</li>
        </ul>
        <h2>Research data you collect</h2>
        <p>
          ToProt can hold research data you collect through its forms, public links and data collectors. Collect only what
          your ethics approval allows, and leave out direct identifiers such as names, phone numbers or ID numbers unless
          your protocol needs them. You are responsible for your participants&apos; data. ToProt stores it for you and does
          not use it for anything else.
        </p>
        <h2>Who processes data for us</h2>
        <ul>
          <li>Supabase: database, authentication and file storage.</li>
          <li>Vercel: web hosting.</li>
          <li>Anthropic: when you use an AI feature (the research assistant, protocol review and field suggestions, Writing AI, PDF questions and paper comparison, evidence table fill, screening suggestions, the Data Studio analyst, and Prepare with AI and Analyse with AI in Data Studio; some of them also have a Deep mode), the text it needs is sent to Anthropic to generate the response: for example your question and the parts of your protocol, references, manuscript, PDF passages or analysis results that the request uses. Prepare with AI sends the names, labels, types, ranges and counts of a dataset&apos;s columns, never its rows, and the answers used in a category only after you agree. Analyse with AI sends the same column details with your protocol&apos;s objectives and variables, never rows or a category&apos;s answers. Columns that look like IDs, names, dates of birth, phone numbers, addresses or free text are left out.</li>
          <li>Voyage AI: passages from the PDFs in your library, the titles and abstracts a literature search finds, the words you search with and, when you search from a project, its title, are sent to match and order results by meaning.</li>
          <li>Render: your protocol content is sent to our document service there to make Word and PDF files.</li>
          <li>Dodo Payments: when you pay for a plan or credits, your email address and the item you are buying are shared with Dodo Payments, which collects your payment details, billing address and any tax information itself. ToProt never receives them. We keep a record of each payment (amount, currency, status and date), the provider&apos;s payment and subscription references, and your credit transactions.</li>
          <li>Resend: sending account and notification emails.</li>
          <li>Cloudflare: receiving emails sent to our support address and passing them to ToProt.</li>
          <li>PubMed, Europe PMC, OpenAlex, Semantic Scholar, Crossref and Unpaywall: literature searches and reference lookups send the search terms, identifier or title you enter. Ask the literature in the AI assistant sends search words that the AI takes from your question. Finding a free copy of a paper sends its DOI to Unpaywall.</li>
          <li>ROR: searching for a study site sends the name you type.</li>
          <li>Google: only if you choose to sign in with Google.</li>
        </ul>
        <h2>Services you choose to connect</h2>
        <ul>
          <li>Google Drive: ToProt can open only the files you pick in Drive and the files it saves there for you.</li>
          <li>OneDrive: Microsoft&apos;s permission covers your OneDrive files; ToProt opens only the files you choose and saves the ones you ask it to.</li>
          <li>Zotero: the key you give ToProt is used to sync references with your Zotero library.</li>
          <li>ORCID: signing in with ORCID, or linking your ORCID iD to your profile.</li>
        </ul>
        <p>Connection keys are stored encrypted. You can disconnect a service at any time.</p>
        <h2>Who can see your projects</h2>
        <p>
          Your projects are private to you and the people you add: members of your team, editors, reviewers and viewers,
          and data collectors, who see only the forms assigned to them and the records they enter. We do not sell your data
          and do not use your projects for advertising.
        </p>
        <h2>People who are not ToProt users</h2>
        <ul>
          <li>Survey respondents: people who answer a public link need no account. Their answers are stored in the project. Their network address is kept only as a one-way hash, used to slow down repeated answers.</li>
          <li>Researchers we contact: we may email researchers about ToProt using a work email address published with their papers (from Europe PMC) or from professional contact lists. ZeroBounce checks that an address can receive mail, and Anthropic helps draft the message. Every email has a link to stop further emails.</li>
          <li>Visitors: we count visits to public pages with our own analytics, with a code that changes every day so it never follows a person. Nothing is sent to another site, and browsers that ask not to be tracked are not counted. No cookie is set for counting. If you arrive from a link with campaign tags (for example one of our ads) or from another website, one small cookie remembers that source for 30 days so a later sign-up can be credited to it. It holds no personal details. If you then register, that source is kept with your account, and we count sign-ups and payments per campaign to judge which ads are worth paying for. From a Google ad we keep only that the visit came from a Google ad, never Google&apos;s click code. Nothing is sent back to the ad platform.</li>
        </ul>
        <h2>How we use usage records</h2>
        <p>
          We use these records to run ToProt, to help you when you ask, and to improve the service. People at ToProt with administrator access can see
          your account details, the campaign or website you first came from, plan, payments, credits, AI usage (feature, model and cost), the counts and dates of what you have done, and how close
          you are to your plan&apos;s limits. The administrator tools do not show the content of your projects: protocols, questionnaires, answers,
          datasets, documents, manuscripts and AI conversations stay private. If you ask for help with something specific and agree, we may look at it
          with you. Each time an administrator opens an account&apos;s page, it is recorded.
        </p>
        <p>
          We also count which parts of the workspace are opened (for example the protocol builder or the library) and how often plan limits are
          reached. These are daily totals with nobody attached: no account, project or content is kept with them.
        </p>
        <h2>How long we keep it</h2>
        <ul>
          <li>Your account and projects: until you delete them or ask us to.</li>
          <li>Page visit counts and daily usage totals: 400 days.</li>
          <li>Technical error reports, which can include a short error message: 90 days.</li>
          <li>Payment records: as long as the law requires for accounts and tax.</li>
        </ul>
        <h2>Deleting projects</h2>
        <p>A project you delete goes to Trash and is deleted for good after 30 days, with its files. You can also delete it for good straight away.</p>
        <h2>Your choices</h2>
        <p>
          Under Uganda&apos;s Data Protection and Privacy Act, 2019, and similar laws where you live, you can ask to see the personal data we hold
          about you, to correct it, to delete it, or to stop a use of it. Ask through the{" "}
          <a href="/contact">contact page</a>. If you are not satisfied with our answer, you can complain to Uganda&apos;s Personal Data Protection Office.
        </p>
      </Prose>
    </PageShell>
  );
}
