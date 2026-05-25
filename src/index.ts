import { buildApp } from "./app.js";
import { env } from "./config.js";

const app = buildApp();

app.listen(env.PORT, () => {
  console.log(`Server is running on port ${env.PORT}`);
});

