import { createHmac, randomBytes } from "node:crypto";
import { text } from "node:stream/consumers";

const password = (await text(process.stdin)).replace(/\r?\n$/, "");
if (password.length < 12 || password.length > 256) throw new Error("Expected a 12–256 character password on stdin.");

const secret = randomBytes(32);
const tag = createHmac("sha256", secret).update(password).digest("base64");
const verifier = { BUGS_ADMIN_VERIFIER: `${secret.toString("base64")}.${tag}` };
if (!process.argv.includes("--password-only")) verifier.BUGS_DATA_KEY = randomBytes(32).toString("base64");
process.stdout.write(JSON.stringify(verifier));
