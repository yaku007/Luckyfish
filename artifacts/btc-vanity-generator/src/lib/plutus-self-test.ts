import { secp256k1 } from '@noble/curves/secp256k1.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';

export type PlutusSelfTestResult = {
  name: string;
  expected: string;
  actual: string;
  passed: boolean;
};

const TEST_PRIVATE_KEY = new Uint8Array(32);
TEST_PRIVATE_KEY[31] = 1;

// Public, fixed test vector only. This key is never generated, persisted, or sent anywhere.
const EXPECTED_PUBLIC_KEY =
  '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';
const EXPECTED_HASH160 = '751e76e8199196d454941c45d1b3a323f1433bd6';
const EXPECTED_P2PKH_ADDRESS = '1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH';
const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function encodeBase58(bytes: Uint8Array): string {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);

  let encoded = '';
  while (value > 0n) {
    const remainder = Number(value % 58n);
    encoded = BASE58_ALPHABET[remainder] + encoded;
    value /= 58n;
  }

  for (const byte of bytes) {
    if (byte !== 0) break;
    encoded = '1' + encoded;
  }
  return encoded;
}

function makeP2pkhAddress(hash160: Uint8Array): string {
  const payload = new Uint8Array(21);
  payload[0] = 0x00;
  payload.set(hash160, 1);

  const firstHash = sha256(payload);
  const checksum = sha256(firstHash).slice(0, 4);
  const checkedPayload = new Uint8Array(payload.length + checksum.length);
  checkedPayload.set(payload);
  checkedPayload.set(checksum, payload.length);
  return encodeBase58(checkedPayload);
}

export function runPlutusSelfTest(): PlutusSelfTestResult[] {
  const publicKey = secp256k1.getPublicKey(TEST_PRIVATE_KEY, true);
  const publicKeyHash = ripemd160(sha256(publicKey));
  const address = makeP2pkhAddress(publicKeyHash);

  const checks = [
    { name: 'secp256k1 public key', expected: EXPECTED_PUBLIC_KEY, actual: toHex(publicKey) },
    { name: 'HASH160 (RIPEMD160(SHA256(pubkey)))', expected: EXPECTED_HASH160, actual: toHex(publicKeyHash) },
    { name: 'Bitcoin mainnet P2PKH test address', expected: EXPECTED_P2PKH_ADDRESS, actual: address },
  ];

  return checks.map((check) => ({
    ...check,
    passed: check.expected === check.actual,
  }));
}
