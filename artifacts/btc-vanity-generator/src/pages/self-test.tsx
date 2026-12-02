import { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldCheck, Square, Wifi, WifiOff } from 'lucide-react';

const BACKEND_URL = ((import.meta as any).env?.VITE_SELF_TEST_API_URL || 'https://luckyfish-self-test-cloud.yakusage007.workers.dev').replace(/\/$/, '');

export default function SelfTestPage() {
  const [isRunning, setIsRunning] = useState(false);
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState('Ready. Connect the safe test backend, then click Start Test.');
  const eventSourceRef = useRef<EventSource | null>(null);
  const outputRef = useRef<HTMLPreElement | null>(null);

  const appendLog = useCallback((line: string) => {
    setOutput((previous) => (previous + '\n' + line).slice(-60000));
  }, []);

  const checkServer = useCallback(async () => {
    if (!BACKEND_URL) {
      setServerOnline(false);
      return;
    }
    try {
      const response = await fetch(`${BACKEND_URL}/health`, { cache: 'no-store' });
      setServerOnline(response.ok);
    } catch {
      setServerOnline(false);
    }
  }, []);

  useEffect(() => {
    void checkServer();
    return () => eventSourceRef.current?.close();
  }, [checkServer]);

  useEffect(() => {
    if (outputRef.current) outputRef.current.scrollTop = outputRef.current.scrollHeight;
  }, [output]);

  const startTest = async () => {
    if (!BACKEND_URL) {
      appendLog('ERROR: VITE_SELF_TEST_API_URL is not configured for this frontend build.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${BACKEND_URL}/api/test/start`, { method: 'POST' });
      if (!response.ok) throw new Error(`Start failed (HTTP ${response.status})`);
      const result = await response.json();
      setIsRunning(Boolean(result.running));
      appendLog(result.message || 'Safe self-test started.');

      eventSourceRef.current?.close();
      const source = new EventSource(`${BACKEND_URL}/api/test/stream`);
      eventSourceRef.current = source;
      source.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          appendLog(data.message || JSON.stringify(data));
        } catch {
          appendLog(event.data);
        }
      };
      source.onerror = () => {
        appendLog('Log stream disconnected. The browser will retry automatically while this page remains open.');
      };
      void checkServer();
    } catch (error) {
      appendLog(error instanceof Error ? error.message : 'Could not start the safe test.');
      setIsRunning(false);
      void checkServer();
    } finally {
      setBusy(false);
    }
  };

  const stopTest = async () => {
    if (!BACKEND_URL) return;
    setBusy(true);
    try {
      const response = await fetch(`${BACKEND_URL}/api/test/stop`, { method: 'POST' });
      if (!response.ok) throw new Error(`Stop failed (HTTP ${response.status})`);
      const result = await response.json();
      setIsRunning(false);
      appendLog(result.message || 'Stop requested.');
      eventSourceRef.current?.close();
      eventSourceRef.current = null;
    } catch (error) {
      appendLog(error instanceof Error ? error.message : 'Could not stop the test.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page-wrap">
      <section className="intro">
        <div className="eyebrow">Safe Self-Test</div>
        <h1>Self-test</h1>
        <p className="intro-copy">
          Runs fixed public SHA-256 test vectors on the separate cloud service. It does not scan wallets or search for private keys.
        </p>
      </section>

      <section className="self-test-page" aria-label="Safe self-test">
        <div className="panel self-test-panel">
          <div className="section-kicker">
            <span className="step-number">01</span>
            Live Test Output
          </div>
          <p className="subhead">
            Start or stop the test and follow its live log output.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', marginBottom: '15px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }} role="status">
              {serverOnline ? <Wifi size={16} /> : <WifiOff size={16} />}
              {serverOnline === null ? 'Checking server…' : serverOnline ? 'Cloud server online' : 'Cloud server offline / not configured'}
            </span>
            <button
              className="small-button"
              type="button"
              onClick={startTest}
              disabled={isRunning || busy || serverOnline === false}
              data-testid="button-run-self-test"
            >
              <ShieldCheck aria-hidden="true" /> Start Test
            </button>
            {isRunning && (
              <button
                type="button"
                onClick={stopTest}
                disabled={busy}
                style={{
                  padding: '10px 15px',
                  backgroundColor: '#ff4d4f',
                  color: 'white',
                  border: 'none',
                  borderRadius: '5px',
                  cursor: busy ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px'
                }}
              >
                <Square size={16} /> Stop Test
              </button>
            )}
            <button type="button" onClick={() => void checkServer()} disabled={busy}>
              Check connection
            </button>
          </div>

          {!BACKEND_URL && (
            <p role="note" className="subhead">
              Backend URL is not set yet. Deploy the separate backend and set VITE_SELF_TEST_API_URL before rebuilding the site.
            </p>
          )}

          <pre
            ref={outputRef}
            aria-live="polite"
            style={{
              backgroundColor: '#000',
              color: '#00ff00',
              padding: '15px',
              borderRadius: '8px',
              height: '400px',
              overflowY: 'auto',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              fontFamily: 'monospace',
              fontSize: '14px',
              border: '1px solid #333'
            }}
          >
            {output}
          </pre>
        </div>
      </section>
    </main>
  );
}
