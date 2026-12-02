import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Zap, Sparkles } from 'lucide-react';
import { MULTI_CHAIN_OPTIONS, type MultiChainName } from '@/lib/multichain';
import { PRIVATE_KEY_LIMIT } from '@/lib/bitcoin';
import { getSearchProgress, saveSearchProgress } from '@/lib/persistence';
import './bitcoin-range-lookup.css';

export default function BitcoinPuzzlePage() {
  const [startHex, setStartHex] = useState('1');
  const [endHex, setEndHex] = useState('100000');
  const [fullStartHex, setFullStartHex] = useState('1');
  const [fullEndHex, setFullEndHex] = useState('100000');
  const [chain, setChain] = useState<MultiChainName>('btc');
  const [numThreads, setNumThreads] = useState<number>(4);
  const [autoBlock, setAutoBlock] = useState<boolean>(true); // 🛠️ خيار البلوكات الأوتوماتيكية
  
  const [status, setStatus] = useState('Ready');
  const [keysPerSec, setKeysPerSec] = useState(0);
  const [currentKey, setCurrentKey] = useState('');
  const [currentBlock, setCurrentBlock] = useState('');
  const [match, setMatch] = useState<any>(null);
  const [notice, setNotice] = useState('');
  const [searching, setSearching] = useState(false);
  const [savedSession, setSavedSession] = useState<any>(null);
  const cursorsRef = useRef<string[]>([]);
  const chunkEndsRef = useRef<string[]>([]);
  const blockStartsRef = useRef<string[]>([]);

  const workersRef = useRef<Worker[]>([]);

  useEffect(() => {
    let mounted = true;
    void getSearchProgress('bitcoin_puzzle_state').then((data) => {
      if (mounted && data && data.cursors?.length && !data.completed) setSavedSession(data);
    });
    return () => { mounted = false; };
  }, []);

  function cleanHex(value: string) {
    return value.trim().replace(/^0x/i, '');
  }

  function formatHex(value: bigint, width: number) {
    return value.toString(16).padStart(width, '0');
  }

  function applyRangePreset(parts: number, partIndex: number) {
    try {
      const startText = cleanHex(fullStartHex);
      const endText = cleanHex(fullEndHex);
      if (!/^[0-9a-f]{1,64}$/i.test(startText) || !/^[0-9a-f]{1,64}$/i.test(endText)) {
        setNotice('Enter valid hexadecimal range values before choosing a preset.');
        return;
      }
      const fullStart = BigInt(`0x${startText}`);
      const fullEnd = BigInt(`0x${endText}`);
      const total = fullEnd - fullStart + 1n;
      if (fullStart < 1n || fullEnd < fullStart || fullEnd >= PRIVATE_KEY_LIMIT) {
        setNotice('The full range must stay inside the valid private-key limits.');
        return;
      }
      if (!Number.isInteger(parts) || parts < 1 || !Number.isInteger(partIndex) || partIndex < 0 || partIndex >= parts || total < BigInt(parts)) {
        setNotice('This range is too small to split into that many non-empty parts.');
        return;
      }

      const divisor = BigInt(parts);
      const quotient = total / divisor;
      const remainder = total % divisor;
      const index = BigInt(partIndex);
      const start = fullStart + index * quotient + (index < remainder ? index : remainder);
      const partSize = quotient + (index < remainder ? 1n : 0n);
      const end = start + partSize - 1n;
      if (start < fullStart || end > fullEnd || start > end) {
        setNotice('The selected part would fall outside the original range.');
        return;
      }
      const width = Math.max(startText.length, endText.length);
      setStartHex(formatHex(start, width));
      setEndHex(formatHex(end, width));
      setNotice('');
    } catch {
      setNotice('Enter valid hexadecimal range values before choosing a preset.');
    }
  }

  function getRangeStats() {
    try {
      const fullStart = BigInt(`0x${cleanHex(fullStartHex)}`);
      const fullEnd = BigInt(`0x${cleanHex(fullEndHex)}`);
      const selectedStart = BigInt(`0x${cleanHex(startHex)}`);
      const selectedEnd = BigInt(`0x${cleanHex(endHex)}`);
      const fullTotal = fullEnd - fullStart + 1n;
      const selectedTotal = selectedEnd - selectedStart + 1n;
      if (fullStart < 1n || fullEnd < fullStart || fullEnd >= PRIVATE_KEY_LIMIT || selectedTotal <= 0n || selectedStart < fullStart || selectedEnd > fullEnd || selectedStart < 1n || selectedEnd >= PRIVATE_KEY_LIMIT) {
        return { percent: '—', keys: 'Invalid range' };
      }
      const exponent = selectedTotal.toString(2).length - 1;
      return {
        percent: `${(Number(selectedTotal * 10000n / fullTotal) / 100).toFixed(2)}%`,
        keys: `~2^${exponent} keys`,
      };
    } catch {
      return { percent: '—', keys: 'Enter valid hex values' };
    }
  }

  function handleSearch(event: FormEvent<HTMLFormElement>, resume?: any) {
    event.preventDefault();
    
    if (searching) {
      workersRef.current.forEach(w => {
        w.postMessage({ type: 'stop' });
        w.terminate();
      });
      workersRef.current = [];
      setSearching(false);
      setStatus('Stopped');
      setNotice('Search stopped by user.');
      return;
    }

    setSearching(true);
    setStatus('Running');
    setMatch(null);
    setKeysPerSec(0);
    const scanStart = resume?.startHex || startHex;
    const scanEnd = resume?.endHex || endHex;
    const scanFullStart = resume?.fullStartHex || fullStartHex;
    const scanRangeLimit = resume?.rangeLimitHex || resume?.fullEndHex || (resume ? scanEnd : fullEndHex);
    const scanChain = resume?.chain || chain;
    const scanAutoBlock = resume?.autoBlock ?? autoBlock;
    setCurrentKey(scanStart);
    setCurrentBlock(`Block: ${scanStart} → ${scanEnd}`);
    setNotice('Fetching addresses...');

    try {
      const startBig = BigInt(`0x${scanStart.trim().replace(/^0x/i, '')}`);
      const endBig = BigInt(`0x${scanEnd.trim().replace(/^0x/i, '')}`);
      const fullStartBig = BigInt(`0x${cleanHex(scanFullStart)}`);
      const fullEndBig = BigInt(`0x${cleanHex(scanRangeLimit)}`);
      const totalKeys = endBig - startBig + 1n;
      const blockStride = resume?.blockStrideHex ? BigInt(`0x${resume.blockStrideHex}`) : totalKeys;

      if (
        startBig < 1n || endBig < startBig || endBig >= PRIVATE_KEY_LIMIT ||
        fullStartBig < 1n || fullEndBig < fullStartBig || fullEndBig >= PRIVATE_KEY_LIMIT ||
        startBig < fullStartBig || endBig > fullEndBig || totalKeys <= 0n
      ) {
        throw new Error("The selected range must stay inside the original Start Hex and End Hex bounds.");
      }

      // Auto Block must scan strictly in ascending key order, one key at a time.
      // Parallel workers are retained when Auto Block is disabled.
      const workerCount = scanAutoBlock
        ? 1
        : Number(totalKeys < BigInt(numThreads) ? totalKeys : BigInt(numThreads));
      const chunkSize = totalKeys / BigInt(workerCount);
      
      let totalSpeed = 0;
      let finishedWorkers = 0;
      const speedMap = new Map<Worker, number>();

      // Older saved Auto Block sessions may contain several parallel cursors.
      // Restart that one in-range block from its beginning rather than risk gaps
      // when converting it to the new strictly sequential single-worker mode.
      const canResumeCursors = resume?.cursors?.length &&
        !(scanAutoBlock && resume.cursors.length > 1);
      const chunks = canResumeCursors
        ? resume.cursors.map((cursor: string, i: number) => ({ start: BigInt('0x' + cursor), end: BigInt('0x' + resume.chunkEnds[i]) }))
        : Array.from({ length: workerCount }, (_, i) => {
            const chunkStart = startBig + BigInt(i) * chunkSize;
            return { start: chunkStart, end: i === workerCount - 1 ? endBig : chunkStart + chunkSize - 1n };
          });
      cursorsRef.current = chunks.map(chunk => chunk.start.toString(16));
      chunkEndsRef.current = chunks.map(chunk => chunk.end.toString(16));
      blockStartsRef.current = chunks.map((chunk, i) => resume?.blockStarts?.[i] || chunk.start.toString(16));
      const sessionBase = {
        startHex: scanStart,
        endHex: scanEnd,
        fullStartHex: scanFullStart,
        rangeLimitHex: scanRangeLimit,
        blockStrideHex: blockStride.toString(16),
        chain: scanChain,
        autoBlock: scanAutoBlock,
        blockStarts: [...blockStartsRef.current],
        chunkEnds: [...chunkEndsRef.current],
        cursors: [...cursorsRef.current],
        timestamp: Date.now(),
        completed: false
      };
      void saveSearchProgress('bitcoin_puzzle_state', sessionBase);

      for (let i = 0; i < chunks.length; i++) {
        const chunkStart = chunks[i].start;
        const chunkEnd = chunks[i].end;

        const worker = new Worker(new URL('../lib/keyhunter.worker.ts', import.meta.url), { type: 'module' });
        workersRef.current.push(worker);
        speedMap.set(worker, 0);

        worker.onmessage = (event) => {
          const message = event.data;

          if (message.type === 'progress') {
            speedMap.set(worker, message.speed);
            totalSpeed = Array.from(speedMap.values()).reduce((a, b) => a + b, 0);
            setKeysPerSec(totalSpeed);
            setCurrentKey(message.currentKeyHex);
            setNotice('Scanning Database...');
            const workerIndex = message.workerIndex ?? i;
            cursorsRef.current[workerIndex] = message.currentKeyHex;
            if (message.blockEnd) chunkEndsRef.current[workerIndex] = message.blockEnd;
            if (message.blockStartHex) blockStartsRef.current[workerIndex] = message.blockStartHex;
            void saveSearchProgress('bitcoin_puzzle_state', {
              ...sessionBase,
              cursors: [...cursorsRef.current],
              chunkEnds: [...chunkEndsRef.current],
              blockStarts: [...blockStartsRef.current],
              timestamp: Date.now()
            });
          } else if (message.type === 'block_done') {
            // Persist the next same-size block assigned to this worker, if one remains.
            const workerIndex = message.workerIndex ?? i;
            if (message.nextStartHex && message.nextEndHex) {
              cursorsRef.current[workerIndex] = message.nextStartHex;
              chunkEndsRef.current[workerIndex] = message.nextEndHex;
              blockStartsRef.current[workerIndex] = message.nextStartHex;
            } else {
              cursorsRef.current[workerIndex] = (BigInt('0x' + message.blockEnd) + 1n).toString(16);
              chunkEndsRef.current[workerIndex] = message.blockEnd;
            }
            void saveSearchProgress('bitcoin_puzzle_state', {
              ...sessionBase,
              cursors: [...cursorsRef.current],
              chunkEnds: [...chunkEndsRef.current],
              blockStarts: [...blockStartsRef.current],
              timestamp: Date.now()
            });
            setCurrentBlock(`Block: ${message.blockStart} → ${message.blockEnd}`);
          } else if (message.type === 'found') {
            setMatch(message.result);
            setStatus('Found');
            setSearching(false);
            void saveSearchProgress('bitcoin_puzzle_state', { ...sessionBase, completed: true, timestamp: Date.now() });
            setNotice(`🎯 Match found: ${message.result.address}`);
            workersRef.current.forEach(w => w.terminate());
            workersRef.current = [];
          } else if (message.type === 'exhausted') {
            finishedWorkers++;
            if (finishedWorkers === chunks.length) {
              void saveSearchProgress('bitcoin_puzzle_state', { ...sessionBase, completed: true, timestamp: Date.now() });
              setStatus('Exhausted');
              setSearching(false);
              setNotice('Range fully scanned. No match found in database.');
              workersRef.current.forEach(w => w.terminate());
              workersRef.current = [];
            }
          } else if (message.type === 'error') {
            setStatus('Error');
            setSearching(false);
            setNotice(message.message || 'Worker error.');
            workersRef.current.forEach(w => w.terminate());
            workersRef.current = [];
          }
        };

        worker.postMessage({
          type: 'scan',
          startHex: chunkStart.toString(16),
          endHex: chunkEnd.toString(16),
          chain: scanChain,
          autoBlock: scanAutoBlock,
          rangeLimitHex: fullEndBig.toString(16),
          blockStrideHex: blockStride.toString(16),
          blockStartHex: blockStartsRef.current[i],
          workerIndex: i,
        });
      }
    } catch (err: any) {
      setStatus('Error');
      setSearching(false);
      setNotice(err.message || 'Invalid range.');
    }
  }

  return (
    <main className="range-lookup-page" data-testid="page-bitcoin-puzzle">
      <header className="range-lookup-intro">
        <div className="range-lookup-kicker"><Zap aria-hidden="true" /> Database Engine Scanner</div>
        <h1>Bitcoin Puzzle Database Hunter</h1>
        <p>Search ranges directly against the live database of funded addresses.</p>
      </header>

      <section className="range-lookup-panel">
        <p className="range-lookup-label">CONFIG</p>
        <h2>Scan Parameters</h2>

        <form onSubmit={handleSearch}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '10px', marginTop: '10px' }}>
            <div className="range-lookup-field" style={{ marginTop: 0 }}>
              <span>Network</span>
              <select
                className="select-control"
                value={chain}
                onChange={(e) => setChain(e.target.value as MultiChainName)}
                disabled={searching}
                style={{ width: '100%', minHeight: '42px', padding: '0 10px', background: 'hsl(var(--background))', color: 'hsl(var(--foreground))', borderRadius: '8px', border: '1px solid hsl(var(--border))' }}
              >
                {MULTI_CHAIN_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label} ({opt.symbol})</option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '10px' }}>
            <div className="range-lookup-field" style={{ marginTop: 0 }}>
              <span>Start Hex</span>
              <input
                type="text"
                value={startHex}
                onChange={(e) => { setStartHex(e.target.value); setFullStartHex(e.target.value); }}
                disabled={searching}
                required
                style={{ width: '100%', minHeight: '42px', padding: '0 10px', background: 'hsl(var(--background))', color: 'hsl(var(--foreground))', borderRadius: '8px', border: '1px solid hsl(var(--border))' }}
              />
            </div>
            <div className="range-lookup-field" style={{ marginTop: 0 }}>
              <span>End Hex</span>
              <input
                type="text"
                value={endHex}
                onChange={(e) => { setEndHex(e.target.value); setFullEndHex(e.target.value); }}
                disabled={searching}
                required
                style={{ width: '100%', minHeight: '42px', padding: '0 10px', background: 'hsl(var(--background))', color: 'hsl(var(--foreground))', borderRadius: '8px', border: '1px solid hsl(var(--border))' }}
              />
            </div>
          </div>

          <div className="puzzle-range-presets" aria-label="Range presets">
            <div className="puzzle-range-summary">
              <strong>{getRangeStats().percent}</strong>
              <span>{getRangeStats().keys}</span>
            </div>
            <div className="puzzle-range-buttons">
              <button type="button" onClick={() => applyRangePreset(2, 0)} disabled={searching}>1st Half</button>
              <button type="button" onClick={() => applyRangePreset(2, 1)} disabled={searching}>2nd Half</button>
              <button type="button" onClick={() => applyRangePreset(4, 0)} disabled={searching}>Q1</button>
              <button type="button" onClick={() => applyRangePreset(4, 1)} disabled={searching}>Q2</button>
              <button type="button" onClick={() => applyRangePreset(4, 2)} disabled={searching}>Q3</button>
              <button type="button" onClick={() => applyRangePreset(4, 3)} disabled={searching}>Q4</button>
              <button type="button" onClick={() => applyRangePreset(1, 0)} disabled={searching}>↶ Full</button>
            </div>
          </div>

          <div style={{ marginTop: '15px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <span style={{ fontSize: '13px', color: 'hsl(var(--muted-foreground))' }}>CPU Threads (Workers)</span>
              <input
                type="range"
                min="1"
                max="8"
                step="1"
                value={numThreads}
                onChange={(e) => setNumThreads(Number(e.target.value))}
                disabled={searching}
                style={{ width: '100%', cursor: 'pointer' }}
              />
              <span style={{ textAlign: 'center', fontWeight: 'bold', color: '#ffbd72' }}>{numThreads} Threads</span>
            </label>
          </div>

          {/* 🛠️ خيار البلوكات الأوتوماتيكية */}
          <div style={{ marginTop: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="checkbox"
              id="autoBlock"
              checked={autoBlock}
              onChange={(e) => setAutoBlock(e.target.checked)}
              disabled={searching}
            />
            <label htmlFor="autoBlock" style={{ fontSize: '12px', color: 'hsl(var(--muted-foreground))', cursor: 'pointer' }}>
              Automatically generate the next same-size block when this block finishes.
            </label>
          </div>

          <div style={{ marginTop: '15px' }}>
            <button
              type="submit"
              className="range-lookup-search"
              style={{ width: '100%', padding: '12px', background: searching ? '#b23d32' : '#e77732', color: '#fff', border: 0, borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}
            >
              {searching ? 'Stop Scan' : 'Start Database Scan'}
            </button>
          </div>
        </form>

        {savedSession && !searching && (
          <div className="puzzle-resume-notice">
            <span>Saved scan session found. Resume from your last saved progress?</span>
            <button type="button" onClick={() => {
              setStartHex(savedSession.startHex);
              setFullStartHex(savedSession.fullStartHex || savedSession.startHex);
              setEndHex(savedSession.endHex);
              setFullEndHex(savedSession.rangeLimitHex || savedSession.fullEndHex || savedSession.endHex);
              setChain(savedSession.chain || 'btc');
              setAutoBlock(Boolean(savedSession.autoBlock));
              const resumeData = savedSession;
              setSavedSession(null);
              handleSearch({ preventDefault() {} } as FormEvent<HTMLFormElement>, resumeData);
            }}>Resume Scan</button>
          </div>
        )}
        {notice && <p style={{ marginTop: '10px', fontSize: '12px', color: '#ffbd72' }}>{notice}</p>}
      </section>

      <section className="puzzle-live-telemetry" style={{ marginTop: '20px', padding: '16px', background: 'hsl(var(--background))', border: '1px solid hsl(var(--border))', borderRadius: '8px', fontFamily: 'monospace' }}>
        <div style={{ fontSize: '11px', color: 'hsl(var(--muted-foreground))', marginBottom: '6px' }}>LIVE TELEMETRY: {status.toUpperCase()}</div>
        {searching ? (
          <div style={{ fontSize: '13px', color: '#ffbd72' }}>
            Scanning Database...<br />
            <span style={{ display: 'block', wordBreak: 'break-all', marginTop: '4px', color: 'hsl(var(--foreground))' }}>
              Key: {currentKey}
            </span>
            {currentBlock && (
              <span style={{ display: 'block', marginTop: '4px', color: 'hsl(var(--muted-foreground))', fontSize: '11px' }}>
                {currentBlock}
              </span>
            )}
            <span style={{ display: 'block', marginTop: '4px', fontWeight: 'bold' }}>
              Speed: {keysPerSec.toLocaleString()} keys/sec
            </span>
          </div>
        ) : (
          <div style={{ fontSize: '13px', color: 'hsl(var(--foreground))' }}>{status === 'Ready' ? 'Idle. Ready to scan.' : `Completed with status: ${status}`}</div>
        )}
      </section>

      {match && (
        <div style={{ marginTop: '20px', padding: '16px', background: 'hsl(var(--background))', border: '2px solid #e77732', borderRadius: '10px' }}>
          <div style={{ color: '#ffbd72', fontWeight: 700, marginBottom: '8px' }}><Sparkles size={14} style={{ display: 'inline', marginRight: 4 }} /> MATCH FOUND!</div>
          
          <div style={{ fontSize: '12px', marginBottom: '6px' }}>
            <span style={{ color: 'hsl(var(--muted-foreground))' }}>Address:</span>
            <code style={{ display: 'block', color: 'hsl(var(--foreground))', wordBreak: 'break-all' }}>{match.address}</code>
          </div>

          <div style={{ fontSize: '12px', marginTop: '8px' }}>
            <span style={{ color: 'hsl(var(--muted-foreground))' }}>Private Key (Hex):</span>
            <code style={{ display: 'block', wordBreak: 'break-all', color: 'hsl(var(--foreground))', marginTop: '2px' }}>{match.privateKeyHex}</code>
          </div>

          {match.privateKeyWif && (
            <div style={{ fontSize: '12px', marginTop: '8px' }}>
              <span style={{ color: 'hsl(var(--muted-foreground))' }}>Private Key (WIF):</span>
              <code style={{ display: 'block', wordBreak: 'break-all', color: 'hsl(var(--foreground))', marginTop: '2px' }}>{match.privateKeyWif}</code>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
