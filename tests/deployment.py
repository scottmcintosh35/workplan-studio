import json
import os
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[1]
def config(extra, overrides):
    env = dict(os.environ, PLANNER_APP_PASSWORD='fixture-placeholder', MSSQL_SA_PASSWORD='fixture-placeholder', ACCEPT_SQL_EULA='Y')
    env.update(overrides)
    args = ['docker','compose','--env-file',str(root/'.env.example'),'-f','compose.yaml']
    if extra: args += ['-f','compose.express.yaml']
    return json.loads(subprocess.check_output(args+['--profile','setup','config','--format','json'],cwd=root,env=env))['services']

base=config(False,{})
assert set(base)=={'app','init'}
assert base['app']['ports'][0]['host_ip']=='127.0.0.1'
assert 'MSSQL_SA_PASSWORD' not in base['app']['environment']
alt=config(True,{'BIND_ADDRESS':'192.0.2.9','WEB_PORT':'8123','SQL_HOST':'example.test,1444'})
assert alt['app']['ports'][0]['host_ip']=='192.0.2.9'
assert str(alt['app']['ports'][0]['published'])=='8123'
assert alt['app']['environment']['SQL_HOST']=='example.test,1444'
assert 'ports' not in alt['sql'] and alt['sql']['environment']['MSSQL_PID']=='Express'
assert not list((root/'app').glob('TestIdentity*')) and not list(root.glob('**/test-users.json'))
print('Loopback default, configurable bindings and SQL host, optional Express, and local-account image inputs passed.')
