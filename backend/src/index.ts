import app from './app';
import { env } from './env';

/** Local / container entry point. Vercel imports src/vercel.ts instead (no listen call). */
app.listen(env.PORT, () => {
  console.log(`Eventopia API listening on http://localhost:${env.PORT}`);
  console.log(`CORS origins: ${env.corsOrigins.join(', ')}`);
});
