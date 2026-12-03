import { createApp } from "./app";

const port = Number(process.env.FORMULAB_SERVER_PORT ?? 8787);
const host = process.env.FORMULAB_SERVER_HOST ?? "127.0.0.1";
createApp({ pythonLockPath: process.env.FORMULAB_PYTHON_LOCK }).listen(port, host, () => {
  console.log(`formulab-server listening on http://${host}:${port}`);
});
