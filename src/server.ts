import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDatabase } from "./db/client.js";

const config = loadConfig();
const db = openDatabase(config.databasePath);
const app = createApp({ db });

const server = app.listen(config.port, (error?: Error) => {
  if (error) {
    db.$client.close();
    throw error;
  }
  console.log(`Server listening on port ${config.port}`);
});

function shutdown() {
  server.close(() => {
    db.$client.close();
    process.exit(0);
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
