export async function parseSpreadsheetFile(file, onProgress) {
  onProgress?.({ percent: 5, message: `Loading ${file.name} into memory...` });
  const buffer = await file.arrayBuffer();

  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/excelWorker.js', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event) => {
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress?.({ percent: msg.percent, message: msg.message });
      } else if (msg.type === 'done') {
        onProgress?.({ percent: 100, message: 'Complete' });
        worker.terminate();
        resolve(msg.batch);
      } else if (msg.type === 'error') {
        worker.terminate();
        reject(new Error(msg.error));
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || 'Excel parsing worker failed.'));
    };

    worker.postMessage({ buffer, fileName: file.name }, [buffer]);
  });
}
