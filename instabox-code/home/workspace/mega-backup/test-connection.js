import { Storage } from "megajs";

const MEGA_EMAIL = process.env.MEGA_EMAIL;
const MEGA_PASSWORD = process.env.MEGA_PASSWORD;

console.log("Testing Mega.io connection...");
console.log("Email:", MEGA_EMAIL ? "✓ Set" : "✗ Not set");
console.log("Password:", MEGA_PASSWORD ? "✓ Set" : "✗ Not set");

if (!MEGA_EMAIL || !MEGA_PASSWORD) {
  console.log("\n❌ Missing credentials!");
  process.exit(1);
}

const store = new Storage({
  username: MEGA_EMAIL,
  password: MEGA_PASSWORD,
});

store.on("ready", () => {
  console.log("\n✅ Successfully connected to Mega.io!");
  console.log("MCP Server is ready to use!");
  process.exit(0);
});

store.on("error", (e) => {
  console.log("\n❌ Connection error:", e.message);
  process.exit(1);
});