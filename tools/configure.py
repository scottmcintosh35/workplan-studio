import os
import secrets
from pathlib import Path

root = Path(__file__).resolve().parents[1]
text = (root / '.env.example').read_text()
for key in ('PLANNER_APP_PASSWORD', 'MSSQL_SA_PASSWORD'):
    text = text.replace(key + '=\n', key + '=Az1_' + secrets.token_hex(32) + '\n')
with os.fdopen(os.open(root / '.env', os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as file:
    file.write(text)
print('Created .env with two independent random database passwords.')
