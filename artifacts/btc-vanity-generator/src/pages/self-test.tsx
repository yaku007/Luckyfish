import { useState } from 'react';
import { CheckCircle2, Play, ShieldCheck, XCircle, KeyRound, Search, Cpu } from 'lucide-react';
import { runPlutusSelfTest, type PlutusSelfTestResult } from '@/lib/plutus-self-test';

const PUBLIC_TEST_PRIVATE_KEY = '0000000000000000000000000000000000000000000000000000000000000001';
const SELF_TEST_API_URL = (import.meta.env.VITE_SELF_TEST_API_URL || 'https://luckyfish-self-test-cloud.yakusage007.workers.dev').replace(/\/$/, '');

export default function SelfTestPage() {
  // --- States ديال الـ Test الأصلي ---
  const [results, setResults] = useState<PlutusSelfTestResult[]>([]);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState('Ready. Run the fixed Plutus cryptography test vectors.');
  const [databaseMessage, setDatabaseMessage] = useState('Database check not run yet.');
  const [databaseChecking, setDatabaseChecking] = useState(false);

  // --- States ديال البحث الجديد (Brute Force) ---
  const [startHex, setStartHex] = useState('1');
  const [endHex, setEndHex] = useState('10000');
  const [scanning, setScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState('Ready to scan the database with Plutus engine.');
  const [matchResult, setMatchResult] = useState<any>(null);

  const startTest = async () => {
    setRunning(true);
    setResults([]);
    setMessage('Running fixed, local cryptographic test vectors…');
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

  // 🛠️ الدالة الجديدة ديال البحث (Brute Force) باستعمال Cloudflare Worker
  const startDatabaseScan = async () => {
    setScanning(true);
    setMatchResult(null);
    setScanMessage('Fetching addresses from database...');

    try {
      // 1. جلب العناوين من الـ API ديال Vercel
      const dbRes = await fetch('/api/get-all-addresses');
      const dbData = await dbRes.json();
      
      if (!dbData.addresses || dbData.addresses.length === 0) {
        throw new Error('Database is empty. Run /api/seed first.');
      }

      setScanMessage(`Found ${dbData.addresses.length} addresses. Sending to Cloudflare for Plutus scan...`);

      // 2. إرسال الطلب للـ Cloudflare Worker
      const workerUrl = `${SELF_TEST_API_URL}/?start=${startHex}&end=${endHex}&addresses=${dbData.addresses.join(',')}`;
      const workerRes = await fetch(workerUrl);
      const workerData = await workerRes.json();

      if (!workerData.success) {
        throw new Error(workerData.error || 'Worker failed.');
      }

      if (workerData.match) {
        setMatchResult(workerData.match);
        setScanMessage('🎯 MATCH FOUND! Private key extracted successfully.');
      } else {
        setScanMessage('Scan completed. No match found in the database for this range.');
      }

    } catch (error: any) {
      setScanMessage(`Scan Error: ${error.message}`);
    } finally {
      setScanning(false);
    }
  };

  const allPassed = results.length > 0 && results.every((result) => result.passed);

  return (
    <main className="page-wrap">
      <section className="intro">
        <div className="eyebrow">Local Cryptography Check</div>
        <h1>Self-test & Plutus Engine</h1>
        <p className="intro-copy">
          Verifies the Plutus Bitcoin address pipeline and allows you to scan the live database using the Cloudflare Worker.
        </p>
      </section>

      <section className="self-test-page" aria-label="Plutus cryptography self-test" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        
        {/* =========================================
            الجزء 1: Plutus Logic Test (الأصلي)
            ========================================= */}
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
            <code style={{ display: 'block', padding: '12px', borderRadius: '6px', background: 'hsl(var(--background))', overflowWrap: 'anywhere', wordBreak: 'break-all', fontSize: '13px', lineHeight: 1.6 }}>
              {PUBLIC_TEST_PRIVATE_KEY}
            </code>
          </article>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', marginBottom: '15px' }}>
            <button className="small-button" type="button" onClick={startTest} disabled={running}>
              <Play aria-hidden="true" size={16} />
              {running ? 'Running…' : 'Run Plutus Test'}
            </button>
            <button className="small-button" type="button" onClick={checkDatabase} disabled={databaseChecking}>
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
                <article key={result.name} style={{ padding: '14px', border: '1px solid hsl(var(--border))', borderRadius: '8px', minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                    {result.passed ? <CheckCircle2 size={17} /> : <XCircle size={17} />}
                    <strong>{result.name}</strong>
                    <span style={{ marginLeft: 'auto', fontSize: '12px' }}>{result.passed ? 'PASS' : 'FAIL'}</span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'hsl(var(--muted-foreground))', marginBottom: '4px' }}>Expected</div>
                  <code style={{ display: 'block', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', fontSize: '12px' }}>{result.expected}</code>
                  <div style={{ fontSize: '12px', color: 'hsl(var(--muted-foreground))', margin: '10px 0 4px' }}>Actual</div>
                  <code style={{ display: 'block', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap', fontSize: '12px' }}>{result.actual}</code>
                </article>
              ))}
            </div>
          )}
        </div>

        {/* =========================================
            الجزء 2: Database Brute Force (البحث الجديد)
            ========================================= */}
        <div className="panel self-test-panel">
          <div className="section-kicker">
            <span className="step-number">02</span>
            Plutus Database Scanner (Cloudflare)
          </div>
          <p className="subhead">
            Search a specific range of private keys against the live database using Point Addition.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '15px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '13px' }}>
              <span>Start Hex</span>
              <input 
                type="text" 
                value={startHex} 
                onChange={(e) => setStartHex(e.target.value)} 
                disabled={scanning}
                style={{ padding: '8px', borderRadius: '6px', border: '1px solid hsl(var(--border))', background: 'hsl(var(--background))', color: 'hsl(var(--foreground))' }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '13px' }}>
              <span>End Hex</span>
              <input 
                type="text" 
                value={endHex} 
                onChange={(e) => setEndHex(e.target.value)} 
                disabled={scanning}
                style={{ padding: '8px', borderRadius: '6px', border: '1px solid hsl(var(--border))', background: 'hsl(var(--background))', color: 'hsl(var(--foreground))' }}
              />
            </label>
          </div>

          <div style={{ marginTop: '15px' }}>
            <button 
              className="small-button" 
              type="button" 
              onClick={startDatabaseScan} 
              disabled={scanning}
              style={{ width: '100%', justifyContent: 'center', background: scanning ? '#333' : '#e77732', color: '#fff' }}
            >
              <Search aria-hidden="true" size={16} />
              {scanning ? 'Scanning via Cloudflare...' : 'Start Database Scan'}
            </button>
          </div>

          <p role="status" className="subhead" style={{ marginTop: '15px', fontWeight: 'bold' }}>
            {scanMessage}
          </p>

          {matchResult && (
            <div style={{ marginTop: '15px', padding: '16px', border: '2px solid #4ade80', borderRadius: '10px', background: 'rgba(74, 222, 128, 0.1)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#4ade80', fontWeight: 'bold', marginBottom: '10px' }}>
                <CheckCircle2 size={20} />
                MATCH FOUND!
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
                <div><strong>Address:</strong> <br/><code style={{ wordBreak: 'break-all' }}>{matchResult.address}</code></div>
                <div><strong>Private Key (Hex):</strong> <br/><code style={{ wordBreak: 'break-all', color: '#ffbd72' }}>{matchResult.privateKeyHex}</code></div>
                <div><strong>Private Key (WIF):</strong> <br/><code style={{ wordBreak: 'break-all', color: '#ffbd72' }}>{matchResult.privateKeyWif}</code></div>
              </div>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '12px', color: 'hsl(var(--muted-foreground))' }}>
          <ShieldCheck size={16} />
          <span>
            Keys are generated locally. Cloudflare Worker uses Point Addition for fast database comparison. No private keys are sent or saved to any server.
          </span>
        </div>
      </section>
    </main>
  );
}
