/** Create the demo accounts and exam in an empty database:  npm run seed -w apps/api */
import { config } from "../config.js";
import { connectDb, disconnectDb } from "../db.js";
import { seedDemo } from "../modules/demo/seed.js";

const target = await connectDb(config.MONGO_URI);
console.log(`Connected to ${target}`);
console.log((await seedDemo()) ?? "The database already has users; nothing was created.");
// Give the background step time to lock rubrics (it needs the AI service).
await new Promise((r) => setTimeout(r, 15000));
await disconnectDb();
