// crypto.randomUUID is only available in secure contexts (HTTPS or localhost). Plain-HTTP LAN
// installs need this fallback before the workspace scripts run.
if (!crypto.randomUUID) {
  crypto.randomUUID = () => {
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    const s = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-');
  };
}
