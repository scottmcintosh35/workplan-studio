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
# Backups: the Express overlay and the Portainer stack run the same backup script, sharing the
# backup folder with SQL Server, on a named volume by default or a host folder when configured.
def mount(service):
    return next(v for v in service['volumes'] if v['target'] == '/var/opt/mssql/backup')
assert mount(alt['sql'])['type'] == mount(alt['backup'])['type'] == 'volume' and mount(alt['backup'])['source'].endswith('sql-backups')
assert mount(alt['sql'])['source'] == mount(alt['backup'])['source']
assert alt['backup']['environment']['BACKUP_TIME'] == '02:30' and alt['backup']['environment']['BACKUP_KEEP_DAYS'] == '14'
assert 'ports' not in alt['backup'] and alt['backup']['depends_on']['sql']['condition'] == 'service_healthy'
bound = config(True, {'BACKUP_PATH': '/srv/workplan-backups'})
assert mount(bound['backup']) ['type'] == mount(bound['sql'])['type'] == 'bind' and mount(bound['backup'])['source'] == '/srv/workplan-backups'
env = dict(os.environ, PLANNER_APP_PASSWORD='fixture-placeholder', MSSQL_SA_PASSWORD='fixture-placeholder', ACCEPT_SQL_EULA='Y', LAN_IP='192.0.2.10')
portainer = json.loads(subprocess.check_output(['docker','compose','-f','compose.portainer.yaml','config','--format','json'],cwd=root,env=env))['services']
assert portainer['backup']['command'] == alt['backup']['command'], 'keep the two backup scripts identical'
assert portainer['backup']['depends_on']['init']['condition'] == 'service_completed_successfully'
assert mount(portainer['sql'])['source'] == mount(portainer['backup'])['source']
print('Loopback default, configurable bindings and SQL host, optional Express, local-account image inputs, and the backup service passed.')
