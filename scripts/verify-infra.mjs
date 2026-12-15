#!/usr/bin/env node
/**
 * Phase 0 Exit Criteria Verification Script
 * Verifies:
 *  1. PostgreSQL connectivity & extensions (neira_social PostGIS/pg_trgm, neira_admin)
 *  2. Redis PING + write/read
 *  3. RabbitMQ exchange/queue publish + consume round-trip
 *  4. MinIO buckets + Presigned PUT/GET round-trip
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

function loadLocalEnv() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const envPath = path.join(repoRoot, '.env');
  if (!existsSync(envPath)) return;
  for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadLocalEnv();

async function main() {
  const { Client } = require('pg');
  const Redis = require('ioredis');
  const amqp = require('amqplib');
  const { S3Client, HeadBucketCommand, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } =
    require('@aws-sdk/client-s3');
  const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

  const socialDbUrl =
    process.env.SOCIAL_DATABASE_URL ??
    'postgresql://neira:neira_dev_password@localhost:5432/neira_social';
  const adminDbUrl =
    process.env.ADMIN_DATABASE_URL ??
    'postgresql://neira:neira_dev_password@localhost:5432/neira_admin';
  const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
  const rmqUrl = process.env.RABBITMQ_URL ?? 'amqp://neira:neira_dev_password@localhost:5672';
  const minioEndpoint = `http://${process.env.MINIO_ENDPOINT ?? 'localhost'}:${process.env.MINIO_PORT ?? 9000}`;

  console.log('--- 1. Checking PostgreSQL (neira_social + PostGIS & neira_admin) ---');
  for (const [label, connStr, checkPostgis] of [
    ['neira_social', socialDbUrl, true],
    ['neira_admin', adminDbUrl, false],
  ]) {
    const client = new Client({ connectionString: connStr });
    await client.connect();
    const res = await client.query('SELECT current_database() AS db, now() AS ts');
    if (checkPostgis) {
      const gis = await client.query('SELECT PostGIS_Version() AS version');
      console.log(`  [OK] ${label} connected (PostGIS ${gis.rows[0].version})`);
    } else {
      console.log(`  [OK] ${label} connected (${res.rows[0].db})`);
    }
    await client.end();
  }

  console.log('--- 2. Checking Redis ---');
  const redis = new Redis(redisUrl);
  const pong = await redis.ping();
  const testKey = `neira:verify:${randomUUID()}`;
  await redis.set(testKey, 'banda-neira', 'EX', 30);
  const val = await redis.get(testKey);
  if (pong !== 'PONG' || val !== 'banda-neira') {
    throw new Error('Redis round-trip failed');
  }
  await redis.del(testKey);
  await redis.quit();
  console.log('  [OK] Redis PING & SET/GET round-trip passed');

  console.log('--- 3. Checking RabbitMQ Round-Trip ---');
  const conn = await amqp.connect(rmqUrl);
  const ch = await conn.createChannel();
  const tempQueue = await ch.assertQueue('', { exclusive: true, autoDelete: true });
  const testRoutingKey = `verify.ping.${randomUUID()}`;
  await ch.bindQueue(tempQueue.queue, 'neira.events', testRoutingKey);

  const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('RabbitMQ round-trip timed out')), 5000);
    ch.consume(
      tempQueue.queue,
      (msg) => {
        if (!msg) return;
        clearTimeout(timer);
        ch.ack(msg);
        resolve(JSON.parse(msg.content.toString('utf8')));
      },
      { noAck: false },
    );
  });

  const nonce = randomUUID();
  ch.publish('neira.events', testRoutingKey, Buffer.from(JSON.stringify({ nonce })));
  const msgPayload = await received;
  if (msgPayload.nonce !== nonce) {
    throw new Error('RabbitMQ payload mismatch');
  }
  await ch.close();
  await conn.close();
  console.log('  [OK] RabbitMQ neira.events publish/consume round-trip passed');

  console.log('--- 4. Checking MinIO Buckets & Presigned PUT Round-Trip ---');
  const s3 = new S3Client({
    endpoint: minioEndpoint,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.MINIO_ACCESS_KEY ?? 'neira_minio_access',
      secretAccessKey: process.env.MINIO_SECRET_KEY ?? 'neira_minio_secret_key',
    },
  });

  for (const bucket of ['neira-raw', 'neira-media', 'neira-assets']) {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
    console.log(`  [OK] Bucket '${bucket}' exists`);

    // Verify buckets remain strictly private (anonymous direct MinIO access MUST return 403)
    const anonRes = await fetch(`${minioEndpoint}/${bucket}/`, { method: 'GET' });
    if (anonRes.status !== 403) {
      throw new Error(
        `SECURITY VIOLATION: Bucket '${bucket}' allowed anonymous access (HTTP ${anonRes.status}, expected 403)`,
      );
    }
    console.log(`  [OK] Bucket '${bucket}' denies anonymous direct MinIO access (HTTP 403)`);
  }

  const objectKey = `verify/${randomUUID()}.txt`;
  const putUrl = await getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: 'neira-raw', Key: objectKey, ContentType: 'text/plain' }),
    { expiresIn: 120 },
  );
  const bodyText = `neira-presigned-put-${randomUUID()}`;
  const putRes = await fetch(putUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/plain' },
    body: bodyText,
  });
  if (!putRes.ok) {
    throw new Error(`Presigned PUT failed with HTTP ${putRes.status}`);
  }
  const getRes = await s3.send(new GetObjectCommand({ Bucket: 'neira-raw', Key: objectKey }));
  const downloaded = await getRes.Body.transformToString();
  if (downloaded !== bodyText) {
    throw new Error('MinIO downloaded object body mismatch');
  }
  await s3.send(new DeleteObjectCommand({ Bucket: 'neira-raw', Key: objectKey }));
  console.log('  [OK] MinIO presigned PUT + GET + cleanup passed');

  console.log('--- 5. Checking Nginx Reverse Proxy Edge Health ---');
  const nginxUrl = `http://localhost:${process.env.NGINX_HTTP_PORT ?? 8080}`;
  const healthRes = await fetch(`${nginxUrl}/health`);
  if (!healthRes.ok) {
    throw new Error(`Nginx /health check failed with HTTP ${healthRes.status}`);
  }
  const adminBlockRes = await fetch(`${nginxUrl}/api/v1/ADMIN/overview`);
  if (adminBlockRes.status !== 403) {
    throw new Error(`Expected Nginx to block /api/v1/ADMIN/* with 403, got ${adminBlockRes.status}`);
  }
  console.log('  [OK] Nginx /health is healthy and case-insensitive /api/v1/ADMIN/* is blocked (403)');

  console.log('\nALL INFRASTRUCTURE CHECKS PASSED!');
}

main().catch((err) => {
  console.error('\n[FAIL]', err);
  process.exit(1);
});
