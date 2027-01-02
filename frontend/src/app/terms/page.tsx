import type { Metadata } from "next";
import { PageHeading, PageShell, Prose } from "@/components/marketing/ui";
import { LEGAL_LAST_UPDATED } from "@/lib/site";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "The terms for using ToProt.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <PageShell>
      <PageHeading
        eyebrow="Legal"
        title="Terms of Service"
        lead={`Last updated ${LEGAL_LAST_UPDATED}. These terms may change.`}
      />
      <Prose>
        <h2>Using ToProt</h2>
        <p>
          You are responsible for the accuracy and ethics of your research. ToProt is a planning tool. It does not
          replace your supervisor, statistician, or ethics committee, and it has no regulatory certification, clinical
          validation or institutional endorsement.
        </p>
        <h2>Calculators and guides</h2>
        <p>
          Calculator results are planning estimates from fixed formulas, and the guides are general educational
          information. Neither is a substitute for review by a qualified statistician, your supervisor or your ethics
          committee. The research calculators are free and work without an account.
        </p>
        <h2>Supervisor review</h2>
        <p>
          An approval recorded in ToProt is an internal supervision record. It is not ethics committee approval,
          institutional approval or journal peer review.
        </p>
        <h2>Generated content</h2>
        <p>
          Documents and AI reviewer questions are drafts. Review them before use. They are provided without any
          guarantee that they are correct or suitable for a particular submission.
        </p>
        <h2 id="ai">How AI works in ToProt</h2>
        <p>What the AI features read, what their output is checked against, and what stays your decision. Working screens keep only a short &ldquo;AI draft&rdquo; tag, which opens a reminder to check it before use, so these notes are gathered here.</p>
        <h3 id="ai-general" className="mt-4 font-semibold text-ink">Everywhere</h3>
        <ul>
          <li>Everything AI writes is marked &ldquo;AI draft&rdquo;. It is written from your own project material, and it can be wrong or miss things, so check it against your sources before you use it.</li>
          <li>Nothing changes in your project until you choose to use a suggestion, and you can edit it after.</li>
          <li>AI findings, reviewer questions and checks are prompts for your own judgement, not a verdict. ToProt does not approve or grade your work.</li>
          <li>Where AI quotes your text, a PDF or a paper, the quote is only shown when the words are found there. A point whose words cannot be found is left out and counted.</li>
          <li>ToProt never generates or guesses a citation: every reference comes from a database, a file you import or what you type.</li>
          <li>Facts, numbers and citations are never added by a rewrite or a tidy-up. When AI tidies your own words, it is told not to add any fact.</li>
          <li>Plain checks that say &ldquo;no AI&rdquo; use fixed rules and no credits. Data Studio analyses, charts and the analysis text are generated from your settings, not by AI.</li>
        </ul>

        <h3 id="ai-toolkit" className="mt-4 font-semibold text-ink">Research Toolkit</h3>
        <ul>
          <li>The calculators run in your browser with fixed formulas and never use AI. Your inputs are not sent anywhere unless you ask AI for help or save to a project.</li>
          <li>&ldquo;Ask AI which tool fits&rdquo; sends your description to AI, which picks one calculator and fills only the values your description states. You check the inputs and press Calculate; the calculator works out every number.</li>
          <li>&ldquo;Explain in plain words&rdquo; and &ldquo;Write sample size paragraph&rdquo; send the calculator&apos;s inputs and result, computed again on ToProt&apos;s server. Every number in what AI writes is checked against that result, and a number that is not found is shown on the text. Such a paragraph cannot be added to a protocol until it is corrected. The formula source comes only from the references stored with the calculator.</li>
          <li>These helps need a free account and use AI credits. A Free account can use them 10 times a day.</li>
        </ul>

        <h3 id="ai-protocol" className="mt-4 font-semibold text-ink">Protocol builder</h3>
        <ul>
          <li>Background drafting reads only the papers filed to the project. Every figure must be quoted in the paper it cites, or the sentence is left out. Check each sentence against the paper it cites before you keep it.</li>
          <li>Finding papers searches Europe PMC, OpenAlex and Semantic Scholar. Retracted papers and papers already in the project are left out.</li>
          <li>Find published figures reads abstracts, and passages of your PDFs, for the numbers a sample size formula needs. A figure is listed only when its quote is found in that paper and holds the number. It reads the first papers a search finds, so it is not a systematic search, and labels such as &ldquo;Self-reported&rdquo; are the AI&apos;s reading. Read the paper and judge whether it fits your population and definition before you use it.</li>
          <li>Field suggestions, the conceptual framework and design suggestions come from AI using your protocol. Edit them to fit your study before you keep them.</li>
          <li>Reviewer questions are questions a reviewer might raise, for your own judgement.</li>
        </ul>

        <h3 id="ai-writing" className="mt-4 font-semibold text-ink">Writing, Journal tab and reporting checks</h3>
        <ul>
          <li>Drafts and suggestions are checked against your own text, references and PDFs. You decide what goes into your manuscript, and a version is saved in History before anything is inserted.</li>
          <li>Protocol blocks are worded only from what your protocol says. Parts you have not filled in are left out.</li>
          <li>In a dissertation or report, results linked to an objective in Data Studio are placed and updated as linked tables and figures, copied from the saved results and never typed in by AI. A table you edit is never replaced: if its result changes later, it is marked instead. Drafted results text is written only from the saved results linked to that objective, and every number in it is checked against them; a number that is not found is shown on the draft. The text stays marked as an AI draft until you accept it, and once accepted it is yours and nothing updates it.</li>
          <li>The AI fit review is an AI reading to help you revise, not the journal&apos;s decision. It never predicts acceptance or suggests references.</li>
          <li>Journals change their rules, and article types differ. Check the journal&apos;s instructions for authors before you submit. Many journals also ask for line numbers, which you add in Word.</li>
          <li>Reporting guideline items are numbered as in the official checklist. Read its full wording there before you submit.</li>
        </ul>

        <h3 id="ai-library" className="mt-4 font-semibold text-ink">PDF library and the AI research assistant</h3>
        <ul>
          <li>When you ask your PDFs, every quote is checked against the PDF text. Statements marked with the sparkle are written by AI; only the quoted passages marked &ldquo;Verified in the document&rdquo; are checked word for word against the PDF&apos;s extracted text.</li>
          <li>Page numbers are PDF pages, which can differ from the printed page numbers. &ldquo;Not stated&rdquo; in a comparison means the passages read did not say, not that the paper does not.</li>
          <li>Text read from a scanned page by OCR can misread letters and numbers. Check it against the original page before you quote it.</li>
          <li>Matching by meaning compares passages, and the titles and abstracts a literature search finds, using embeddings from Voyage AI.</li>
          <li>Ask the literature reads the titles and abstracts a search finds, not the full papers, and only the first papers of each search. It is not a systematic search. A statement is shown only when its quote and its figures are found in the papers it cites, but AI can still misread what a quote means, so read the paper before you cite it.</li>
          <li>The AI research assistant can read your project but never changes it. Citations to references that are not in your saved references are removed, and so are sources it named but never read.</li>
          <li>The Literature Explorer searches the databases directly, so every result is a real record from that database and no citation is invented.</li>
          <li>&ldquo;Start from a question&rdquo; in the Literature Explorer uses AI only to suggest the question&apos;s concepts, MeSH headings and search words. Each MeSH heading is checked against the MeSH vocabulary of the US National Library of Medicine; a heading that is not found there, or that could not be checked, is left out of the query. The search words are not checked, so read the query and edit it before you search. When you log the search or send it to Screening, the question is saved with it, and the log says whether you edited the drafted query.</li>
        </ul>

        <h3 id="ai-reviews" className="mt-4 font-semibold text-ink">Systematic reviews</h3>
        <ul>
          <li>Screening suggestions are checked against your protocol&apos;s eligibility criteria and the record&apos;s own words. They never decide: accept each one yourself, or decide differently.</li>
          <li>Extraction and evidence table suggestions come with the words they were taken from, found in the PDF or, for the evidence table, in the abstract. In the evidence table, a value whose words or numbers are not in the paper&apos;s text is dropped. No cell changes until you choose to use a value.</li>
          <li>&ldquo;Abstract only&rdquo; means the value was read from the abstract, not the full paper. &ldquo;Not in the abstract&rdquo; does not mean the paper leaves it out. Credit estimates are approximate; you are charged for what a request really uses.</li>
        </ul>

        <h3 id="ai-data-studio" className="mt-4 font-semibold text-ink">Data Studio</h3>
        <ul>
          <li>The AI analyst works only from results the statistics engine has computed. Only summary tables, estimates and checks are sent, never your data rows. It is told your study design and the objective from your protocol. When you ask your own questions about a result, your earlier questions and its answers about that result are sent with each new question. It can suggest an analysis to run, but it never runs one.</li>
          <li>Every number in the analyst&apos;s text is checked against the computed results, and any number that is not found is shown to you.</li>
          <li>&ldquo;Prepare with AI&rdquo; proposes new columns and checks. It is sent your request, your dataset&apos;s column names, labels and types, the lowest and highest value of each measurement, how many cells are filled or blank, how many say yes in a yes/no column, and how many different answers a category has. It is also sent a few lines of your protocol: the design, the research question, the variables with their roles and descriptions, and your operational definitions. Your data rows are never sent. What was sent is shown in the panel.</li>
          <li>&ldquo;Analyse with AI&rdquo; proposes one analysis for each objective of your protocol, or for the aim you write when there is no protocol, with the columns it uses and a one-line reason. It is sent your objectives, your planned analyses, your protocol&apos;s variables with their roles and descriptions, and your dataset&apos;s column names, labels, types, ranges and counts. Your data rows and the answers in your categories are never sent. AI never calculates a result: ToProt checks each proposal against your data, and its own engine computes every number when you run it. What was sent is shown in the panel. A follow-up question about the plan sends the same details, the plan on screen and your question; a change it proposes joins the plan only when you add it.</li>
          <li>&ldquo;Describe your chart&rdquo; in the Visualization Studio, and the figures Analyse with AI proposes, choose a chart type and the columns it uses. AI is sent your request and the same column names, labels, types, ranges and counts, never your rows, and never draws the chart: ToProt draws it from your data.</li>
          <li>The analysis log records what was done to a dataset and why: each saved data step with the request it answered, each analysis with how its adjusted factors were chosen, and suggestions one AI step makes for another. The results chat, Analyse with AI, Prepare with AI and the writing tasks are sent this log as text, never your rows. A suggestion waits in its step until you open or dismiss it; nothing runs by itself.</li>
          <li>The answers used in a category, such as the names of occupations, are sent only when a request needs them and you agree. The panel shows them first, with how many rows have each.</li>
          <li>Columns that look like IDs, names, dates of birth, phone numbers, addresses or free text are left out, with their names. Fixed rules recognise them from the column&apos;s name, label and values and can miss one, so remove identifiers you do not need before you import a file, and do not type them in a request.</li>
          <li>AI writes only the plan. ToProt checks that its columns, answers and formulas exist in your dataset, calculates every value and counts the result. Nothing is added until you add it, and your existing columns are not changed. A plan can still differ from what you meant, so read the formula or groups and the counts first. Suggestions under &ldquo;Found in your data&rdquo;, combining right and left eye columns, the comparison with your protocol, whether each objective&apos;s planned analysis is ready, and labels from your questionnaires follow fixed rules and use no AI.</li>
          <li>Only project members can see a project&apos;s data.</li>
          <li>Analysis suggestions from your study design follow fixed rules. They are a starting point, not a verdict.</li>
          <li>The methods text is written from the saved versions, so it covers saved steps only. Check it against your protocol before using it.</li>
        </ul>
        <h2>Literature search</h2>
        <p>
          The Literature Explorer shows records from PubMed (US National Library of Medicine), Europe PMC, OpenAlex,
          Semantic Scholar and Crossref as those services supply them, and links to Global Index Medicus, African Index
          Medicus and African Journals Online. Check the details of a record before you cite it. ToProt is not affiliated
          with or endorsed by these services.
        </p>
        <h2>Acceptable use</h2>
        <ul>
          <li>Collect and store participant data only as your ethics approval allows, and leave out direct identifiers unless your protocol needs them. You are responsible for the research data you collect.</li>
          <li>Do not attempt to bypass usage limits, access other users&apos; data, or disrupt the service.</li>
        </ul>
        <h2>AI credits, plans and payments</h2>
        <ul>
          <li>AI features use credits. A request is charged for the processing it actually used. Failed requests are not charged. AI features may be limited or paused, for example when credits run out.</li>
          <li>The Free plan needs no payment details and includes limited projects and a one-time introductory allowance of AI credits. ToProt Pro, ToProt Advanced, ToProt Teams and prepaid credit packs are paid. Current prices, quotas and plan contents are shown on the <a href="/pricing">pricing page</a> and may change; a change does not affect a period you have already paid for.</li>
          <li>Paid plans are billed monthly and renew automatically each month until you cancel. You can cancel at any time from the Billing page; cancelling stops future charges and your plan stays active until the end of the period you have already paid for. Plan credits reset each billing period and unused plan credits do not carry over; this includes a team&apos;s shared credits. A move to a smaller plan takes effect once the period you have paid for ends. You are never charged for anything you have not completed a payment for.</li>
          <li>Prepaid credit packs can be bought only while you have an active paid subscription, and are separate from plan credits. Plan credits are used first. Purchased credits expire on the date shown at purchase and on your billing page, and expired credits cannot be used or refunded.</li>
          <li>A plan or credits are added only after the payment has been confirmed with the payment provider.</li>
          <li>Payments are processed by Dodo Payments, which acts as the merchant of record: it sells to you, collects any sales tax or VAT that applies, and issues your receipt. Prices on our site are shown before tax. ToProt does not see or store your payment details.</li>
          <li>If something goes wrong with a payment, or you believe you were charged in error, contact us and we will look into it. Refunds are considered case by case.</li>
        </ul>
        <h2>Availability</h2>
        <p>
          The service is provided as is, and features may change or be withdrawn. See the{" "}
          <a href="/privacy">privacy policy</a> for how data is handled.
        </p>
      </Prose>
    </PageShell>
  );
}
