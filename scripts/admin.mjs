#!/usr/bin/env node
import env from "../server/src/config/env.js";
import { closeClient } from "../server/src/db/mongo.js";
import {
  countAdmins,
  deleteAdmin,
  issueTemporaryPassword,
  listAdmins,
  normalizeUsername,
  resetTotp,
  revokeAllSessions,
} from "../server/src/services/adminAuth.js";

/**
 * The only way an admin account comes into existence.
 *
 * There is no sign up page for admins and no "forgot password" email. An
 * account is made by someone who already holds the database credentials,
 * at a terminal. That is the whole trust model, and it is why the password
 * below is printed once and never stored in a readable form.
 */

const USAGE = `
Store admin accounts

  npm run admin -- create [username]    create an account and print a temporary password
  npm run admin -- reset <username>     issue a fresh temporary password
  npm run admin -- reset-2fa <username> turn off the authenticator code (lost phone)
  npm run admin -- list                 list accounts and their state
  npm run admin -- revoke <username>    sign that account out everywhere
  npm run admin -- delete <username>    delete the account

The default username is "admin". A temporary password lasts 24 hours and
only opens the change password screen.
`;

const GREY = "\u001b[90m";
const BOLD = "\u001b[1m";
const RESET = "\u001b[0m";

const when = (date) => (date instanceof Date ? `${date.toISOString().replace("T", " ").slice(0, 16)} UTC` : "never");

function printCredentials({ username, password, expiresAt, created }) {
  const rule = "=".repeat(58);
  console.log(`\n${BOLD}${rule}\n  ${created ? "Admin account created" : "Temporary password reissued"}\n${rule}${RESET}\n`);
  console.log(`  Sign in at   ${env.adminPath}   (ADMIN_PATH in .env)`);
  console.log(`  Username     ${BOLD}${username}${RESET}`);
  console.log(`  Password     ${BOLD}${password}${RESET}`);
  console.log(`  Expires      ${when(expiresAt)}\n`);
  console.log(`${GREY}  This is shown once and cannot be read back later. It only gets`);
  console.log(`  you as far as setting a real password.${RESET}\n`);
}

async function main() {
  const [command = "help", target] = process.argv.slice(2);
  if (["help", "--help", "-h"].includes(command)) {
    console.log(USAGE);
    return 0;
  }
  if (!env.mongo.configured) {
    console.error("MONGODB_URI is not set. Fill it in in .env and try again.");
    return 1;
  }

  const needTarget = () => {
    if (!target) throw new Error(`Which account? npm run admin -- ${command} <username>`);
    return normalizeUsername(target);
  };

  switch (command) {
    case "create":
    case "reset": {
      const username = command === "create" ? target ?? "admin" : needTarget();
      const result = await issueTemporaryPassword(username);
      if (command === "create" && !result.created) console.log(`${GREY}That account already existed, so its password was reset.${RESET}`);
      printCredentials(result);
      return 0;
    }
    case "reset-2fa": {
      const username = needTarget();
      if (!(await resetTotp(username))) throw new Error(`No account called ${username}.`);
      console.log(`Authenticator turned off for ${username}, and every session signed out.`);
      return 0;
    }
    case "list": {
      const accounts = await listAdmins();
      if (accounts.length === 0) {
        console.log("No admin accounts yet. Create one with: npm run admin -- create");
        return 0;
      }
      for (const a of accounts) {
        const locked = a.lockedUntil instanceof Date && a.lockedUntil > new Date();
        console.log(`\n  ${BOLD}${a.username}${RESET}`);
        console.log(`    password    ${a.mustChangePassword ? `temporary, expires ${when(a.passwordExpiresAt)}` : "set"}`);
        console.log(`    2FA         ${a.totpEnabled ? "on" : "off"}`);
        console.log(`    last login  ${when(a.lastLoginAt)}`);
        console.log(`    status      ${locked ? `locked until ${when(a.lockedUntil)}` : "active"}`);
      }
      console.log("");
      return 0;
    }
    case "revoke": {
      const username = needTarget();
      const count = await revokeAllSessions(username);
      console.log(`Signed out ${count} session${count === 1 ? "" : "s"} for ${username}.`);
      return 0;
    }
    case "delete": {
      const username = needTarget();
      const before = await countAdmins();
      if (!(await deleteAdmin(username))) throw new Error(`No account called ${username}.`);
      console.log(`Deleted ${username}.`);
      if (before === 1) console.log(`${GREY}That was the last admin. Run npm run admin -- create to make another.${RESET}`);
      return 0;
    }
    default:
      console.error(`Unknown command: ${command}`);
      console.log(USAGE);
      return 1;
  }
}

main()
  .then(async (code) => {
    await closeClient();
    process.exit(code);
  })
  .catch(async (error) => {
    console.error(`\nFailed: ${error.message}`);
    await closeClient();
    process.exit(1);
  });
