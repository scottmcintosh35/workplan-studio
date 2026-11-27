import hashlib
import io
import sys
import tarfile
import urllib.request
from pathlib import Path

# Fetch the official browser distribution, verified before extraction. An optional
# local package argument supports offline builds from a verified upstream mirror.
url = 'https://registry.npmjs.org/exceljs/-/exceljs-4.4.0.tgz'
sha = '8adac13d192ce80e11304732d3ab96708b2c64bb54771b5da4f946e5eea55a18'
data = Path(sys.argv[1]).read_bytes() if len(sys.argv) > 1 else urllib.request.urlopen(url, timeout=60).read()
if hashlib.sha256(data).hexdigest() != sha:
    sys.exit('ExcelJS archive checksum mismatch')
with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
    js = archive.extractfile('package/dist/exceljs.min.js').read()
target = Path(__file__).resolve().parents[1] / 'web/exceljs.min.js'
target.write_bytes(js)
