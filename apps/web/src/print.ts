/** Opens the browser's print dialog for a complete HTML document (Save as PDF or print). */
export function printHtml(html: string): void {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();
  const w = frame.contentWindow!;
  const done = () => setTimeout(() => frame.remove(), 1000);
  w.addEventListener('afterprint', done);
  // Wait for images (company logo) so they appear on the printout; give up after 3 s.
  const imgs = Array.from(doc.images).filter((i) => !i.complete);
  const loaded = Promise.all(imgs.map((i) => new Promise((r) => { i.onload = i.onerror = r; })));
  const timeout = new Promise((r) => setTimeout(r, 3000));
  void Promise.race([loaded, timeout]).then(() =>
    setTimeout(() => {
      w.focus();
      w.print();
    }, 100),
  );
}
