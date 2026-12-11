# Admin guide

This guide is for the person who owns the Luma catalog. It covers the admin
account, two-factor sign-in, the team, and the audit log in Phase 5B-1.
Template mode, catalog editing and the asset library are the next 5B slice; the
storefront and customer projects are unchanged while this guide applies.

## 1. Create the first admin (once)

This is a server/terminal step, not something done in the browser.

```bash
pnpm db:migrate
pnpm admin:create --email owner@example.com
```

The command prints a **one-time setup link**. It works for 30 minutes and only
once. Open it on the same deployment, then continue with step 2. Do not email the
link, paste it into a ticket or commit it.

The command refuses to run if an admin already exists. That is intentional: use
**Users → Invite a team member** for every later admin or designer.

## 2. Sign in and set up the authenticator

1. Open `/admin`. If you are signed out, Luma sends you to sign in.
2. Enter your email and use the magic link.
3. After the link opens, Luma asks you to set up two-factor authentication.
4. Scan the QR code with an authenticator app (1Password, Google Authenticator,
   Authy, Microsoft Authenticator, etc.) or type the manual key.
5. Enter the current six-digit code and choose **Verify and enable**.
6. **Save the ten recovery codes offline now.** They are shown once. Each works
   once if you lose the authenticator. Treat them like backup keys.

Every new browser session asks for a six-digit code after the magic link. Admin
and designer sessions expire after a period of inactivity (30 minutes for
admins, 60 minutes for designers by default) and have an absolute maximum
(8 hours for admins, 12 hours for designers). These are configurable by the
operator.

## 3. The admin shell

| Section        | What it does now                                                                                                  |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| Dashboard      | Template counts by status, recent template edits, recent customer projects and catalog items needing attention.   |
| Templates      | Placeholder for the next slice. The 31 current templates remain live on the storefront.                           |
| Catalog groups | Placeholder for group and series editing in the next slice.                                                       |
| Assets         | Placeholder for sticker/background/logo uploads and licences in the next slice.                                   |
| Projects       | Placeholder for designer customer-project access in the next slice. Recent projects are visible on the dashboard. |
| Users          | Admin-only. Invite staff, change roles, disable/enable accounts, reset 2FA.                                       |
| Audit log      | Admin-only. Filter who changed what, when, entity and request id.                                                 |

The sidebar hides admin-only sections from designers. Designers can read the
dashboard and will get template drafting in the next slice; they cannot manage
users or read the audit log.

## 4. Invite a designer or admin

1. Go to **Users**.
2. Enter their email and choose **Designer** or **Admin**.
3. Choose **Send invitation**. The recipient gets a link that expires after
   72 hours.
4. The recipient signs in with that email and accepts the invitation.
5. They must set up an authenticator before the admin shell opens.

Only admins can invite. Invitations can be replaced by sending a newer one; the
old link stops working. An invitation sent to the wrong address can be left to
expire — it cannot grant access unless the recipient can also receive that
email's magic link.

## 5. Change a role, disable an account or reset 2FA

On **Users**:

- **Role** changes take effect at the next request. The user's sessions are
  revoked so they must sign in again with the new role.
- **Disable** immediately signs the account out and blocks sign-in. **Enable**
  restores access.
- **Reset 2FA** clears the authenticator and recovery codes. The user must enrol
  again. Their other sessions are revoked.
- The last active admin cannot be demoted or disabled. Promote or invite another
  admin first.

Sensitive changes ask for a fresh code if your last verification was more than
10 minutes ago. This is the step-up prompt, not a bug. Complete it and repeat the
action.

## 6. Audit log

Every team action is recorded: invitation sent/accepted, role change, disable,
enable, 2FA reset, 2FA enrolment and verification, and later template
publish/unpublish/delete. Each row shows the actor, action, entity, a
before/after summary and the request id. Give that request id to a developer when
investigating an incident.

## 7. If you lose your authenticator

- Use one of your saved recovery codes at the verification screen. It is
  consumed immediately.
- If you have no recovery codes, ask another admin to reset your 2FA from
  **Users**.
- If the only admin is locked out, the bootstrap command deliberately refuses to
  create a second admin. Follow the operator's documented database recovery
  procedure; do not add a shared admin account as a workaround.

## 8. Troubleshooting

| Symptom                                              | What to check                                                                                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Setup link says invalid/expired                      | Links are single-use and expire after 30 minutes. If no admin exists yet, run the bootstrap command again.                           |
| Magic link never arrives                             | Check spam, then the mail provider/Mailpit. Existing sessions and 2FA still work.                                                    |
| Code rejected                                        | Use the current code, check the device clock is automatic, or use a recovery code. Repeated failures lock verification for a period. |
| “This action needs a fresh two-factor verification”  | Enter a current code in the prompt, then repeat the change.                                                                          |
| Admin page returns 404 while signed in as a customer | Customer accounts cannot open `/admin`. Ask an admin to invite the address.                                                          |
