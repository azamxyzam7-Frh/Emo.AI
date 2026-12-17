function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderMarkdownInto(container, rawText) {
  if (!container) return;
  const text = String(rawText || '');

  if (window.marked && window.DOMPurify) {
    window.marked.setOptions({ breaks: true, gfm: true });
    const rawHtml = window.marked.parse(text);
    container.innerHTML = window.DOMPurify.sanitize(rawHtml);
  } else {
    container.innerHTML = `<p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>`;
  }

  const preBlocks = container.querySelectorAll('pre');
  preBlocks.forEach((pre) => {
    const codeEl = pre.querySelector('code');
    if (!codeEl) return;

    if (window.hljs) {
      window.hljs.highlightElement(codeEl);
    }

    if (pre.querySelector('.code-block-header')) return;
    const langMatch = (codeEl.className || '').match(/language-([a-zA-Z0-9_+-]+)/);
    const langLabel = langMatch ? langMatch[1] : 'code';

    const header = document.createElement('div');
    header.className = 'code-block-header';

    const langSpan = document.createElement('span');
    langSpan.textContent = langLabel;

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'copy-code-btn';
    copyBtn.textContent = 'Salin Kode';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(codeEl.innerText);
        copyBtn.textContent = 'Tersalin ✓';
        setTimeout(() => (copyBtn.textContent = 'Salin Kode'), 1600);
      } catch {
        copyBtn.textContent = 'Gagal';
      }
    });

    header.append(langSpan, copyBtn);
    pre.prepend(header);
  });
}
