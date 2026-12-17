const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'csv', 'json', 'js', 'ts', 'jsx', 'tsx', 'py', 'html', 'css', 'java', 'cpp', 'c', 'sql', 'xml', 'yaml', 'yml'
]);

ekspor fungsi asinkron fetchSystemStatus() {
  const [healthRes, modelsRes, authRes] = await Promise.all([
    fetch('/api/health').then((r) => r.json()).catch(() => ({ aiConfigured: false })),
    fetch('/api/models').then((r) => r.json()).catch(() => ({ models: [] })),
    fetch('/api/auth-config').then((r) => r.json()).catch(() => ({ enabled: false }))
  ]);
  kembalikan { kesehatan: healthRes, model: modelsRes.models || [], authConfig: authRes };
}

ekspor fungsi asinkron encodeAttachmentFile(file) {
  if (!file) throw new Error('File tidak ditemukan.');
  jika (ukuran file > 3 * 1024 * 1024) {
    throw new Error(`Ukuran "${file.name}" melebihi batas 3 MB.`);
  }

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const isInlineBinary =
    file.type.startsWith('image/') || file.type === 'application/pdf' || ext === 'pdf';

  jika (isInlineBinary) {
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      pembaca.muat = () => {
        const res = String(reader.result || '');
        resolve(res.split(',')[1] || '');
      };
      reader.onerror = () => reject(new Error('Gagal membaca file biner.'));
      reader.readAsDataURL(file);
    });

    kembalikan {
      jenis: 'inline',
      nama: nama.file,
      mimeType: file.type || (ext === 'pdf' ? 'application/pdf' : 'image/png'),
      data: base64,
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null
    };
  }

  jika (TEXT_EXTENSIONS.has(ext) || file.type.startsWith('text/')) {
    const textContent = await file.text();
    kembalikan {
      jenis: 'teks',
      nama: nama.file,
      mimeType: file.type || 'text/plain',
      textContent
    };
  }

  throw new Error(`Format "${file.name}" belum didukung. Gunakan PDF, Gambar, CSV, JSON, TXT, atau Kode.`);
}

ekspor fungsi asinkron streamEmoChat(payload, { sinyal, onMeta, onDelta, onGrounding, onDone, onError }) {
  const response = await fetch('/api/chat', {
    metode: 'POST',
    header: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    sinyal
  });

  jika (!response.ok) {
    let errMsg = `Kesalahan server (${response.status})`;
    coba {
      const errJson = await response.json();
      jika (errJson.error) errMsg = errJson.error;
    } catch { /* abaikan */ }
    throw new Error(errMsg);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  biarkan buffer = '';

  const dispatchEventBlock = (block) => {
    const lines = block.split('\n');
    misalkan nama acara = 'pesan';
    biarkan dataStr = '';
    untuk (konstanta baris dari baris) {
      jika (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
    }
    jika (!dataStr) kembalikan;

    biarkan diuraikan;
    coba {
      parsed = JSON.parse(dataStr);
    } catch {
      kembali;
    }

    jika (eventName === 'meta' && onMeta) maka onMeta(parsed);
    jika (eventName === 'delta' && onDelta) onDelta(parsed.text || '');
    jika (eventName === 'grounding' && onGrounding) maka onGrounding(parsed);
    jika (eventName === 'done' && onDone) maka onDone(parsed);
    else if (eventName === 'error' && onError) onError(new Error(parsed.message || 'Kesalahan AI'));
  };

  while (true) {
    const { done, value } = await reader.read();
    jika (selesai) berhenti;
    buffer += decoder.decode(value, { stream: true });

    let sepIndex;
    selama ((sepIndex = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, sepIndex).trim();
      buffer = buffer.slice(sepIndex + 2);
      jika (blok) dispatchEventBlock(blok);
    }
  }
}
