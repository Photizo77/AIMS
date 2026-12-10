# AIMS — Sign-in accounts (verified)

AIMS has exactly **two** system users. Anyone else is added through the
onboarding pipeline (Employee Information Form → provision login, role, 2FA,
assets), which issues their own credentials.

| Name | Role | Sign-in | Access |
|---|---|---|---|
| **Maya Namutebi** | Company Administrator | `admin@aims.org` | People directory, onboarding, payslips, leave, contracts, appraisals, offboarding, inventory, documents |
| **Okello Komakech** | System Administrator | `sysadmin@aims.org` | Everything — every module, role management and audit |

Password for both on the hosted deployment: **`Ardhi@2026`**

## How sign-in is enforced

The hosted app authenticates against the AIMS backend (Neon Postgres `users`
table, bcrypt cost 10), but the frontend now **only admits accounts that exist in
the roster** (`src/data/roster.ts`) or are provisioned hires:

- `admin@aims.org` always resolves to **Maya Namutebi** / Company Administrator,
  even though the database row may still carry the old name.
- `sysadmin@aims.org` resolves to **Okello Komakech** / System Administrator.
- Any other backend account is refused with *"This account is not provisioned in
  AIMS"* — the credential may be valid server-side, but the app will not open.

To add a third system user: add them to `src/data/roster.ts` (id, name, email,
`loginEmail`, role, department) and give them a backend account — or onboard them
through the pipeline, which issues credentials directly.

## Offline / local development

With no `VITE_API_URL` configured, the two roster emails accept any password
(demo mode). Onboarded hires must use the temporary password issued to them.
