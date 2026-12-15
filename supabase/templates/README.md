# Auth email templates

Supabase sends the sign-up confirmation and password reset emails. These are ToProt's versions, pasted into
Supabase > Authentication > Emails > Templates (editable once custom SMTP is on: Resend, sender no-reply@toprot.org).

| Supabase template | Subject | Body |
| --- | --- | --- |
| Confirm sign up | Confirm your ToProt account | `confirm-signup.html` |
| Reset password | Reset your ToProt password | `reset-password.html` |
| Password changed (security notification) | Your ToProt password was changed | `password-changed.html` |

The links go to ToProt's own `/auth/confirm` page with a token hash, not to `{{ .ConfirmationURL }}`:

- they work when the email is opened on another device (the default link needs the browser that asked for it);
- nothing happens until the person presses the button there, so an email scanner opening the link cannot use it up.

`{{ .SiteURL }}` is Supabase > Authentication > URL Configuration > Site URL, which must be `https://www.toprot.org`.
The other templates (invite, magic link, change email, reauthentication, and the other security notifications) are not used by ToProt.
