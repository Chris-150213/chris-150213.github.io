import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { json } from "node:stream/consumers";

const input = await json(process.stdin);
const accounts = {};
const digest = value => createHash("sha256").update(value).digest("base64");
for (const username of ["Boat", "Chris"]) {
  const { password, extra } = input[username];
  if (![password, extra].every(value => typeof value === "string" && value.length >= 8 && value.length <= 256)) {
    throw new Error("Invalid credentials");
  }
  const salt = randomBytes(32);
  const material = JSON.stringify([username, digest(password), digest(extra)]);
  const key = pbkdf2Sync(material, salt, 100000, 32, "sha256");
  const verifier = createHmac("sha256", key).update("BCCL admin").digest("base64");
  accounts[username] = { salt: salt.toString("base64"), verifier };
}
const secrets = { BUGS_ACCOUNTS: JSON.stringify(accounts) };
if (process.argv.includes("--initialize")) secrets.BUGS_DATA_KEY = randomBytes(32).toString("base64");
process.stdout.write(JSON.stringify(secrets));
