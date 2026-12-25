#!/usr/bin/env bash
# aims-users.sh — inspect and repair AIMS accounts straight from the database.
#
#   bash aims-users.sh list
#   bash aims-users.sh ensure <email> "<Full Name>" <ROLE> ["<password>"]
#   bash aims-users.sh invite <name-email-role.tsv>
#   bash aims-users.sh delete-test ["%@aims.test"]
#
# It runs a small Node script inside the production api container, which is the
# only place that has both the pg/bcryptjs dependencies and the production
# DATABASE_URL. `ensure` creates the account when the email is unknown and
# resets the password when it exists — used to repair an admin login when the
# documented password no longer matches the database.
#
# `delete-test` removes the throwaway test accounts (and the rows that block
# their deletion). The pattern defaults to '%@aims.test' and must look like a
# test pattern: addresses ending in '@ardhi.org.ug' or '@aims-co.org' are
# refused, so no real account can be swept away by a typo.
#
# With no password argument, `ensure` generates one and prints it once.
set -euo pipefail

DIR="${AIMS_DIR:-/srv/aims/production}"
COMPOSE="$DIR/docker-compose.yml"
IMAGE_ENV="$DIR/image.env"
CMD="${1:-}"; shift || true

case "$CMD" in
  list) ;;
  ensure) ;;
  invite)
    TSV="${1:-}"
    [ -n "$TSV" ] && [ -f "$TSV" ] || { echo "❌ usage: aims-users.sh invite <name-email-role.tsv>"; exit 2; }
    ;;
  delete-test)
    pattern="${1:-%@aims.test}"
    case "$pattern" in
      *@ardhi.org.ug|*@aims-co.org|@*)
        echo "❌ refusing to delete with pattern '$pattern' — pass something like '%@aims.test'"
        exit 2
        ;;
    esac
    ;;
  *) echo "usage: aims-users.sh list | ensure <email> \"<Full Name>\" <ROLE> [password] | invite <tsv> | delete-test [pattern]"; exit 2 ;;
esac

JS=/tmp/aims-users.mjs
cat > "$JS" <<'JSEOF'
import { Client } from 'pg';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

const [cmd, ...args] = process.argv.slice(2);
const client = new Client({ connectionString: process.env.DATABASE_URL });

async function main() {
  await client.connect();

  if (cmd === 'list') {
    const r = await client.query(
      `select email, name, role, status, department
         from users
        order by case role when 'SYS_ADMIN' then 1 when 'COMPANY_ADMIN' then 2
                            when 'ED' then 3 when 'CD' then 4 else 9 end, email`
    );
    console.log(`${r.rows.length} account(s)`);
    for (const u of r.rows) {
      console.log(
        `  ${String(u.role).padEnd(16)} ${String(u.status).padEnd(9)} ${u.email.padEnd(38)} ${u.name}`
      );
    }
    return;
  }

  if (cmd === 'ensure') {
    const [emailArg, name, role, password] = args;
    if (!emailArg || !name || !role) throw new Error('usage: ensure <email> "<Full Name>" <ROLE> [password]');
    const email = emailArg.trim().toLowerCase();
    const generated = !password;
    const pw = password || randomBytes(12).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
    const hash = bcrypt.hashSync(pw, 10);

    const existing = await client.query('select id from users where email = $1', [email]);
    if (existing.rows.length) {
      // sessions_valid_after ends every session issued before this moment.
      await client.query(
        `update users
            set name = $2, role = $3, status = 'active', password_hash = $4,
                sessions_valid_after = now(), updated_at = now()
          where email = $1`,
        [email, name, role, hash]
      );
      console.log(`✓ updated ${email} — role ${role}, password reset (existing sessions ended)`);
    } else {
      await client.query(
        `insert into users (email, name, password_hash, role, status, mfa_enabled, mfa_method)
         values ($1, $2, $3, $4, 'active', false, 'email')`,
        [email, name, hash, role]
      );
      console.log(`✓ created ${email} — role ${role}`);
    }
    if (generated) console.log(`  temporary password: ${pw}`);
    return;
  }

  if (cmd === 'invite') {
    const file = args[0] || '/tmp/invite.tsv';
    const fs = await import('node:fs');
    // sendInvite() runs inside the real notification services, which reach the
    // database through the app's own drizzle pool — that pool must be
    // initialized here or issueInviteCode()/dispatch() throw "Database not
    // initialized" and no code is created (the accounts still get inserted,
    // which is exactly how the first run lost its emails).
    const { initializeDatabase } = await import('../dist/config/database.js');
    await initializeDatabase();
    // The real invitation sender from the running image: same activation-code
    // email POST /admin/users sends, so this path cannot drift from it.
    const { sendInvite } = await import('../dist/services/notifications/accounts.js');

    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
    console.log(`${lines.length} record(s) in ${file}`);

    let created = 0, invited = 0, skipped = 0, problems = 0;
    for (const line of lines) {
      const [rawName, rawEmail, rawRole, rawDept] = line.split('\t').map((s) => (s ?? '').trim());
      const email = (rawEmail || '').toLowerCase();
      if (!email) continue;
      const name = rawName || email.split('@')[0];
      const role = rawRole || 'GRANT_WRITER';
      const department = rawDept || (role === 'INNOVATOR' ? 'Innovation' : 'Grants');

      const existing = await client.query('select id, email, name, role from users where email = $1', [email]);
      let user;
      if (existing.rows.length) {
        user = existing.rows[0];
        // An account with no live activation code never received its invitation
        // (or the code expired) — send one now. A live code means the invite is
        // already sitting in their inbox, so leave it alone.
        const live = await client.query(
          `select 1 from auth_tokens
            where user_id = $1 and purpose = 'invite' and used_at is null and expires_at > now()`,
          [user.id]
        );
        if (live.rows.length) {
          console.log(`  · ${name.padEnd(26)} ${email} — already invited, skipped`);
          skipped++;
          continue;
        }
        console.log(`  ~ ${name.padEnd(26)} ${email} — account exists with no live code, inviting now`);
      } else {
        const pw = randomBytes(12).toString('hex').slice(0, 24); // nobody ever sees this
        const inserted = await client.query(
          `insert into users (email, name, password_hash, role, status, department, mfa_enabled, mfa_method)
           values ($1, $2, $3, $4, 'active', $5, false, 'email')
           returning id, email, name, role`,
          [email, name, bcrypt.hashSync(pw, 10), role, department]
        );
        created++;
        user = inserted.rows[0];
      }

      try {
        const sent = await sendInvite(user);
        if (sent) { console.log(`  ✓ ${name.padEnd(26)} ${email} — ${user.role} (invite emailed)`); invited++; }
        else { console.log(`  ⚠ ${name.padEnd(26)} ${email} — ${user.role} (EMAIL NOT SENT)`); problems++; }
      } catch (e) {
        console.log(`  ✗ ${name.padEnd(26)} ${email} — invite failed: ${e.message}`);
        problems++;
      }
    }
    console.log(`── created ${created} · invited ${invited} · already invited ${skipped} · problems ${problems}`);
    return;
  }

  if (cmd === 'delete-test') {
    const pattern = args[0] || '%@aims.test';
    const found = await client.query(
      'select id, email, name, role from users where email like $1 order by email',
      [pattern]
    );
    if (!found.rows.length) {
      console.log(`no accounts match '${pattern}'`);
      return;
    }
    const ids = found.rows.map((r) => r.id);
    console.log(`deleting ${ids.length} account(s) matching '${pattern}':`);
    for (const u of found.rows) console.log(`  - ${u.role.padEnd(16)} ${u.email.padEnd(34)} ${u.name}`);

    // Remove what blocks the delete first: forms.owner_id and
    // file_attachments.uploaded_by are ON DELETE RESTRICT, while
    // forms.submitted_by/approved_by, documents.owner_id and
    // permissions.granted_by have no cascade at all. Everything else
    // (auth_tokens, sessions, permissions.user_id, mail, notification_log…)
    // cascades from users.
    await client.query('begin');
    try {
      const att = await client.query('delete from file_attachments where uploaded_by = any($1::uuid[])', [ids]);
      const frm = await client.query(
        'delete from forms where owner_id = any($1::uuid[]) or submitted_by = any($1::uuid[]) or approved_by = any($1::uuid[])',
        [ids]
      );
      const doc = await client.query('delete from documents where owner_id = any($1::uuid[])', [ids]);
      const prm = await client.query('update permissions set granted_by = null where granted_by = any($1::uuid[])', [ids]);
      const usr = await client.query('delete from users where id = any($1::uuid[])', [ids]);
      await client.query('commit');
      console.log(
        `✓ deleted ${usr.rowCount} account(s) · ${frm.rowCount} form(s) · ${doc.rowCount} document(s) · ${att.rowCount} attachment(s) · ${prm.rowCount} permission row(s) releas`
      );
    } catch (e) {
      await client.query('rollback');
      throw e;
    }
    return;
  }

  throw new Error(`unknown command: ${cmd}`);
}

main()
  .then(() => client.end())
  .catch(async (e) => {
    console.error(`❌ ${e.message}`);
    try { await client.end(); } catch { /* ignore */ }
    process.exit(1);
  });
JSEOF

MOUNTS=(-v "$JS:/app/tools/aims-users.mjs")
ARGS=("$@")
if [ "$CMD" = "invite" ]; then
  # Mount the list read-only and point the script at the container path.
  TSV_ABS="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
  MOUNTS+=(-v "$TSV_ABS:/tmp/invite.tsv:ro")
  ARGS=("/tmp/invite.tsv")
fi

docker compose --env-file "$IMAGE_ENV" -f "$COMPOSE" \
  run --rm --no-deps "${MOUNTS[@]}" api \
  node /app/tools/aims-users.mjs "$CMD" "${ARGS[@]}"
rc=$?
rm -f "$JS"
exit $rc
