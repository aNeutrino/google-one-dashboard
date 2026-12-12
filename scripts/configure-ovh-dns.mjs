#!/usr/bin/env node
/**
 * Automatically points <OVH_SUBDOMAIN>.<OVH_DOMAIN> (e.g. one.fjfj.pl)
 * to this host's private Tailscale IPv4 (100.x.y.z) and IPv6 (fd7a:...) via OVH API.
 *
 * Reads credentials ONLY from local .env — never hardcode secrets in git.
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';

const ENDPOINTS = {
  'ovh-eu': 'https://eu.api.ovh.com/1.0',
  'ovh-ca': 'https://ca.api.ovh.com/1.0',
  'ovh-us': 'https://api.us.ovhcloud.com/1.0'
};

const baseUrl = ENDPOINTS[process.env.OVH_ENDPOINT || 'ovh-eu'];
const appKey = process.env.OVH_APP_KEY;
const appSecret = process.env.OVH_APP_SECRET;
const consumerKey = process.env.OVH_CONSUMER_KEY;
const domain = process.env.OVH_DOMAIN || 'fjfj.pl';
const subDomain = process.env.OVH_SUBDOMAIN || 'one';

if (!appKey || !appSecret || !consumerKey) {
  console.error('Missing OVH_APP_KEY, OVH_APP_SECRET, or OVH_CONSUMER_KEY in local .env');
  process.exit(1);
}

function detectTailscaleIp(flag) {
  try {
    return execSync(`tailscale ip ${flag}`, { encoding: 'utf8' }).trim().split('\n')[0];
  } catch {
    return null;
  }
}

const ipv4 = process.env.TAILSCALE_IPV4 || detectTailscaleIp('-4');
const ipv6 = process.env.TAILSCALE_IPV6 || detectTailscaleIp('-6');

if (!ipv4) {
  console.error('Could not detect Tailscale IPv4 via `tailscale ip -4`. Set TAILSCALE_IPV4 in .env.');
  process.exit(1);
}

async function ovhRequest(method, path, bodyObj = null) {
  const timeRes = await fetch(`${baseUrl}/auth/time`);
  const timestamp = await timeRes.text();
  const url = `${baseUrl}${path}`;
  const body = bodyObj ? JSON.stringify(bodyObj) : '';

  const toSign = [appSecret, consumerKey, method, url, body, timestamp].join('+');
  const signature = '$1$' + crypto.createHash('sha1').update(toSign).digest('hex');

  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Ovh-Application': appKey,
      'X-Ovh-Consumer': consumerKey,
      'X-Ovh-Timestamp': timestamp,
      'X-Ovh-Signature': signature
    },
    body: body || undefined
  });

  if (!res.ok) {
    throw new Error(`OVH API ${method} ${path} failed (${res.status}): ${await res.text()}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function upsertRecord(fieldType, target) {
  const ids = await ovhRequest(
    'GET',
    `/domain/zone/${domain}/record?fieldType=${fieldType}&subDomain=${encodeURIComponent(subDomain)}`
  );

  if (ids.length > 0) {
    await ovhRequest('PUT', `/domain/zone/${domain}/record/${ids[0]}`, {
      subDomain,
      target,
      ttl: 300
    });
    console.log(`Updated ${fieldType} ${subDomain}.${domain} -> ${target} (record #${ids[0]})`);
  } else {
    const created = await ovhRequest('POST', `/domain/zone/${domain}/record`, {
      fieldType,
      subDomain,
      target,
      ttl: 300
    });
    console.log(`Created ${fieldType} ${subDomain}.${domain} -> ${target} (record #${created.id})`);
  }
}

await upsertRecord('A', ipv4);
if (ipv6) {
  await upsertRecord('AAAA', ipv6);
}
await ovhRequest('POST', `/domain/zone/${domain}/refresh`);
console.log(`OVH DNS zone ${domain} refreshed. ${subDomain}.${domain} now resolves exclusively inside your Tailnet.`);
