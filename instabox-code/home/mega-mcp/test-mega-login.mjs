import { Storage } from "megajs";

const storage = new Storage({
  email: process.env.MEGA_EMAIL,
  password: process.env.MEGA_PASSWORD,
});

storage.on("ready", () => {
  console.log("LOGIN OK");
  const keys = Object.keys(storage.root.children || {});
  console.log("root children:", keys.length);
  for (const k of keys.slice(0, 10)) {
    const f = storage.root.children[k];
    console.log("  -", f.name, f.size || "folder");
  }
  process.exit(0);
});
storage.on("error", (e) => {
  console.error("LOGIN FAILED:", e.message);
  process.exit(1);
});
setTimeout(() => { console.error("TIMEOUT"); process.exit(2); }, 30000);
