import pgPromise from 'pg-promise'
import { Connector } from '@google-cloud/cloud-sql-connector'

let db = null;

export async function initEngineDatabase() {
  try {
    const connector = new Connector();

    const clientOpts = await connector.getOptions({
      instanceConnectionName: process.env.INSTANCE_CONNECTION_NAME,
      ipType: "PUBLIC",
      authType: "PASSWORD",
    });

    const pgp = pgPromise();

    db = pgp({
      ...clientOpts,
      user: process.env.DB_USER,
      password: process.env.DB_PASS,
      database: process.env.DB_NAME,
      max: 5,
      idleTimeoutMillis: 10000,
    });

    await db.connect();
    console.log("🚀 Motor conectado a Cloud SQL");
    return db;

  } catch (err) {
    console.error("❌ Error conectando el motor a Cloud SQL:", err);
    return null;
  }
}

export function getDb() {
  return db;
}
