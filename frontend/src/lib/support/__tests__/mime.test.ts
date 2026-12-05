import { describe, expect, it } from "vitest";
import { decodeWords, parseAddress, parseEmail, parseParams } from "../mime";
import { htmlToText, parseInbound, splitMessageIds } from "../inbound";

const crlf = (s: string) => s.replace(/\r?\n/g, "\r\n");

const MULTIPART = crlf(`From: =?UTF-8?Q?Jos=C3=A9_P=C3=A9rez?= <Jose.Perez@Example.org>
To: support@toprot.org
Subject: =?UTF-8?B?UmU6IENhbm5vdCBzaWduIGlu?= =?UTF-8?B?IMOpbMOodmU=?=
Message-ID: <abc123@mail.example.org>
In-Reply-To: <first@mail.example.org>
References: <root@mail.example.org>
 <first@mail.example.org>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="outer"

--outer
Content-Type: multipart/alternative; boundary="inner"

--inner
Content-Type: text/plain; charset="utf-8"
Content-Transfer-Encoding: quoted-printable

Hello, I cannot sign in. Caf=C3=A9 =
continues here.
--inner
Content-Type: text/html; charset="utf-8"

<p>Hello, I <b>cannot</b> sign in.</p>
--inner--
--outer
Content-Type: application/pdf; name="screenshot.pdf"
Content-Disposition: attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf
Content-Transfer-Encoding: base64

JVBERi0xLjQK
--outer--
`);

describe("MIME reader", () => {
  it("reads sender, encoded subject, threading headers, the plain-text part and attachment details", () => {
    const e = parseEmail(new TextEncoder().encode(MULTIPART));
    expect(e.from).toEqual({ address: "jose.perez@example.org", name: "José Pérez" });
    expect(e.subject).toBe("Re: Cannot sign in élève");
    expect(e.messageId).toBe("<abc123@mail.example.org>");
    expect(e.inReplyTo).toBe("<first@mail.example.org>");
    expect(splitMessageIds(e.references)).toEqual(["<root@mail.example.org>", "<first@mail.example.org>"]);
    expect(e.text).toBe("Hello, I cannot sign in. Café continues here.");
    expect(e.html).toContain("<b>cannot</b>");
    expect(e.attachments).toEqual([{ filename: "résumé.pdf", mimeType: "application/pdf", size: 9 }]);
  });

  it("uses the HTML part, as text, when there is no plain-text part, and never keeps markup", () => {
    const raw = crlf(`From: someone@example.com
Subject: Hi
Content-Type: text/html; charset=iso-8859-1
Content-Transfer-Encoding: quoted-printable

<html><head><style>p{}</style><script>alert(1)</script></head><body><p>Caf=E9 &amp; tea</p><a href=3D"https://x.test/a">link</a></body></html>
`);
    const r = parseInbound(raw, { to: "Support@Toprot.org" });
    expect(r.body).toBe("Café & tea\n\nlink (https://x.test/a)");
    expect(r.body).not.toMatch(/<|alert/);
    expect(r.mailbox).toBe("support@toprot.org");
    expect(r.from_email).toBe("someone@example.com");
  });

  it("falls back to the envelope sender and marks a message the Worker cut down to its headers", () => {
    const r = parseInbound(crlf("Subject: Big file\nMessage-ID: <big@x>\n\n"), { from: "Big@Sender.test", truncated: true });
    expect(r.from_email).toBe("big@sender.test");
    expect(r.truncated).toBe(true);
    expect(r.body).toMatch(/too large/);
    expect(r.message_id).toBe("<big@x>");
  });

  it("reads plain addresses, quoted names and RFC 2231 parameters", () => {
    expect(parseAddress('"Smith, Ann" <ann@x.org>')).toEqual({ address: "ann@x.org", name: "Smith, Ann" });
    expect(parseAddress("bob@x.org (Bob)")).toEqual({ address: "bob@x.org", name: "Bob" });
    expect(parseAddress("no address here")).toBeNull();
    expect(parseParams('attachment; filename*0="long"; filename*1="name.txt"').params.filename).toBe("longname.txt");
    expect(decodeWords("=?iso-8859-1?q?caf=E9_ol=E9?=")).toBe("café olé");
  });

  it("turns HTML into readable text", () => {
    expect(htmlToText("<ul><li>One</li><li>Two</li></ul><br>&#x2713; &lt;ok&gt;")).toBe("- One\n- Two\n\n✓ <ok>");
  });
});
