import { useState } from 'react';
import { CheckCircle2, Play, ShieldCheck, XCircle, KeyRound } from 'lucide-react';
import { runPlutusSelfTest, type PlutusSelfTestResult } from '@/lib/plutus-self-test';

const PUBLIC_TEST_PRIVATE_KEY = '0000000000000000000000000000000000000000000000000000000000000001';
const SELF_TEST_API_URL = (import.meta.env.VITE_SELF_TEST_API_URL || 'https://luckyfish-self-test-cloud.yakusage007.workers.dev').replace(/\\/$/, '');

export default function SelfTestPage() {
  const [results, setResults] = useState<PlutusSelfTestResult[]>([]);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState('Ready. Run the fixed Plutus cryptography test vectors.');
  const [databaseMessage, setDatabaseMessage] = useState('Database check not run yet.');
  const [databaseChecking, setDatabaseChecking] = useState(false);

  const startTest = async () => {
    setRunning(true);
    setResults([]);
    setMessage('Running fixed, local cryptographic test vectors…');

    // Yield once so the running state is visible before the deterministic checks execute.
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    try {
      const checks = runPlutusSelfTest();
      setResults(checks);
      const passed = checks.every((check) => check.passed);
      setMessage(passed
        ? 'All Plutus self-tests passed. No network or wallet scan was performed.'
        : 'One or more checks failed. Review the actual and expected values below.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The local self-test failed.');
    } finally {
      setRunning(false);
    }
  };

  const checkDatabase = async () => {
    setDatabaseChecking(true);
    setDatabaseMessage('Checking Cloudflare connection to the existing address database…');
    try {
      const response = await fetch(`${SELF_TEST_API_URL}/api/test/database-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const result = await response.json();
      if (!response.ok || !result.connected) {
        throw new Error(result.error || `Database check failed (HTTP ${response.status}).`);
      }
      setDatabaseMessage(
        result.fixture_found
          ? 'Cloudflare connected to the repo database. The fixed public test address was found.'
          : 'Cloudflare connected to the repo database. The fixed public test address was not found.'
      );
    } catch (error) {
      setDatabaseMessage(error instanceof Error ? error.message : 'Could not check the database connection.');
    } finally {
      setDatabaseChecking(false);
    }
  };

  const allPassed = results.length > 0 && results.every((result) => result.passed);

  return (
    <main className="page-wrap">
      <section className="intro">
        <div className="eyebrow">Local Cryptography Check</div>
        <h1>Self-test</h1>
        <p className="intro-copy">
          Verifies the Plutus Bitcoin address pipeline against one fixed, public test vector.
          The database check uses Cloudflare and the existing repo API with that same fixed test address only.
        </p>
      </section>

      <section className="self-test-page" aria-label="Plutus cryptography self-test">
        <div className="panel self-test-panel">
          <div className="section-kicker">
            <span className="step-number">01</span>
            Plutus Logic Test
          </div>
          <p className="subhead">
            Checks secp256k1 public-key derivation, HASH160, and Base58Check P2PKH address encoding.
          </p>

          <article
            aria-label="Public test private key"
            style={{
              margin: '16px 0',
              padding: '16px',
              border: '1px solid hsl(var(--border))',
              borderRadius: '10px',
              background: 'hsl(var(--muted) / 0.25)',
              minWidth: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
              <KeyRound aria-hidden="true" size={18} />
              <strong>Private Key — Public Test Vector</strong>
              <span style={{ marginLeft: 'auto', fontSize: '11px', fontWeight: 700 }}>TEST ONLY</span>
            </div>
            <code
              style={{
                display: 'block',
                padding: '12px',
                borderRadius: '6px',
                background: 'hsl(var(--background))',
                overflowWrap: 'anywhere',
                wordBreak: 'break-all',
                fontSize: '13px',
                lineHeight: 1.6,
              }}
            >
              {PUBLIC_TEST_PRIVATE_KEY}
            </code>
            <p className="subhead" style={{ marginTop: '10px', fontSize: '12px' }}>
              This is the publicly known scalar 1 used only for deterministic testing. It is NOT secret
              and must never be used to protect funds or as a real wallet key.
            </p>
          </article>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', marginBottom: '15px' }}>
            <button
              className="small-button"
              type="button"
              onClick={startTest}
              disabled={running}
              data-testid="button-run-self-test"
            >
              <Play aria-hidden="true" size={16} />
              {running ? 'Running…' : 'Run Plutus Test'}
            </button>
            <button
              className="small-button"
              type="button"
              onClick={checkDatabase}
              disabled={databaseChecking}
              data-testid="button-check-database"
            >
              {databaseChecking ? 'Checking database…' : 'Check Cloudflare + Database'}
            </button>
            {results.length > 0 && (
              <span role="status" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                {allPassed ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                {allPassed ? 'All checks passed' : 'Test failure'}
              </span>
            )}
          </div>

          <p role="status" className="subhead">{message}</p>
          <p role="status" className="subhead" style={{ marginTop: '8px' }}>{databaseMessage}</p>

          {results.length > 0 && (
            <div style={{ display: 'grid', gap: '12px', marginTop: '16px' }}>
              {results.map((result) => (
                <article
                  key={result.name}
                  style={{
                    padding: '14px',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: '8px',
                    minWidth: 0,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                    {result.passed ? <CheckCircle2 size={17} /> : <XCircle size={17} />}
                    <strong>{result.name}</strong>
                    <span style={{ marginLeft: 'auto', fontSize: '12px' }}>
                      {result.passed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'hsl(var(--muted-foreground))', marginBottom: '4px' }}>Expected</div>
                  <code style={{ display: 'block', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', fontSize: '12px' }}>
                    {result.expected}
                  </code>
                  <div style={{ fontSize: '12px', color: 'hsl(var(--muted-foreground))', margin: '10px 0 4px' }}>Actual</div>
                  <code style={{ display: 'block', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', fontSize: '12px' }}>
                    {result.actual}
                  </code>
                </article>
              ))}
            </div>
          )}

          <div style={{ marginTop: '18px', display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '12px', color: 'hsl(var(--muted-foreground))' }}>
            <ShieldCheck size={16} />
            <span>
              Test-only fixture: scalar 1 is a published demonstration vector. It is not a wallet search,
              and no key or address is submitted to a server.
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
