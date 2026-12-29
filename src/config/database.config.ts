import { resolveDatabaseConnection } from './database-connection';

export default () => ({
  // DATABASE_URL when set (hosted), otherwise DB_HOST / DB_PORT / DB_USERNAME / DB_PASSWORD / DB_DATABASE (local).
  database: resolveDatabaseConnection(process.env),
  firebase: {
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_PRIVATE_KEY,
  },
});
