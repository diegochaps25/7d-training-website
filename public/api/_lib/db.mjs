import pg from "pg";
import { applyMigrations } from "./schema.mjs";

// Public Supabase Root 2021 CA, expires April 2031
// https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt
const supabaseCA = `-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD
YXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----`;

const cache = globalThis;

function databaseUrl() {
  return process.env.DATABASE_URL?.trim() ?? "";
}

export function databaseConfigured() {
  return databaseUrl() !== "";
}

export function attachLocalDatabase(query) {
  cache.assessmentLocalSql = query;
}

function unconfigured() {
  const error = new Error("DATABASE_URL is not set");
  error.code = "database_unconfigured";
  return error;
}

function connectionOptions(connectionString) {
  const url = new URL(connectionString);
  if (!url.hostname.endsWith(".pooler.supabase.com")) return { connectionString };

  // pg parses SSL parameters after the options object, replacing its CA.
  for (const key of ["sslmode", "ssl", "sslcert", "sslkey", "sslrootcert"]) {
    url.searchParams.delete(key);
  }
  return {
    connectionString: url.toString(),
    ssl: { ca: supabaseCA, rejectUnauthorized: true, servername: url.hostname },
  };
}

async function postgresSql(text, params) {
  cache.assessmentPool ??= new pg.Pool({
    ...connectionOptions(databaseUrl()),
    max: process.env.VERCEL ? 1 : 5,
    idleTimeoutMillis: 10_000,
  });
  cache.assessmentMigrated ??= migratePostgres().catch((error) => {
    cache.assessmentMigrated = undefined;
    throw error;
  });
  await cache.assessmentMigrated;
  const result = await cache.assessmentPool.query(text, params);
  return result.rows;
}

async function migratePostgres() {
  const client = new pg.Client({
    ...connectionOptions(process.env.DATABASE_URL_UNPOOLED?.trim() || databaseUrl()),
  });
  await client.connect();
  try {
    await client.query("set lock_timeout = '60s'");
    await client.query("select pg_advisory_lock(7272741)");
    const query = (text, params = []) => client.query(text, params).then((result) => result.rows);
    await applyMigrations({
      query,
      transaction: async (fn) => {
        await client.query("begin");
        try {
          await fn(query);
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      },
    });
  } finally {
    await client.query("select pg_advisory_unlock(7272741)").catch(() => undefined);
    await client.end();
  }
}

export async function sql(text, params = []) {
  if (databaseConfigured()) return postgresSql(text, params);
  if (typeof cache.assessmentLocalSql === "function") return cache.assessmentLocalSql(text, params);
  throw unconfigured();
}
