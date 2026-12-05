import { store, dbMode } from "../services/store.js";
import { hasLiveProvider } from "../config/index.js";

export async function stats(req, res) {
  const report = await store.adminStats();
  return res.json({ ...report, db: dbMode(), live: hasLiveProvider() });
}
