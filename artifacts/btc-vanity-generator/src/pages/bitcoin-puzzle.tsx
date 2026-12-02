// ... (نفس الـ imports ديالك)

export default function BitcoinPuzzlePage() {
  // ... (نفس الـ states ديالك)

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    
    if (searching) {
      // ... (نفس كود الإيقاف)
    }

    setSearching(true);
    setStatus('Running');
    setMatch(null);
    setKeysPerSec(0);
    setCurrentKey(startHex);
    setCurrentBlock(`Block: ${startHex} → ${endHex}`);
    setNotice('Fetching addresses and initializing workers...');

    try {
      // ... (نفس كود حساب النطاق chunkSize)

      for (let i = 0; i < numThreads; i++) {
        // ... (نفس كود الـ chunkStart و chunkEnd)

        const worker = new Worker(new URL('../lib/keyhunter.worker.ts', import.meta.url), { type: 'module' });
        workersRef.current.push(worker);
        speedMap.set(worker, 0);

        // 🛠️ معالجة Crash الـ Worker
        worker.onerror = (event) => {
          setStatus('Error');
          setSearching(false);
          setNotice(`Worker crash: ${event.message}`);
          workersRef.current.forEach(w => w.terminate());
          workersRef.current = [];
        };

        worker.onmessage = (event) => {
          const message = event.data;

          if (message.type === 'started') {
            setNotice('Workers started. Fetching addresses...');
          } else if (message.type === 'progress') {
            speedMap.set(worker, message.speed);
            totalSpeed = Array.from(speedMap.values()).reduce((a, b) => a + b, 0);
            setKeysPerSec(totalSpeed);
            setCurrentKey(message.currentKeyHex);
            setNotice('Scanning Database...');
          } else if (message.type === 'block_done') {
            // ...
          } else if (message.type === 'found') {
            // ...
          } else if (message.type === 'exhausted') {
            // ...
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
          chain,
          autoBlock,
          workerIndex: i,
        });
      }
    } catch (err: any) {
      // ...
    }
  }

  // ... (نفس كود الـ JSX ديالك)
}
