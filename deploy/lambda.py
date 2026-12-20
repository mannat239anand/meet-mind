"""Deploy the built MeetMind demo on an active AWS Free account. Run from repo root."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import time
import zipfile

NAME = 'meetmind-prototype'
REGION = subprocess.check_output(['aws', 'configure', 'get', 'region'], text=True).strip()
ROLE = NAME + '-runtime'

def aws(*args, missing=None, data=None):
    with tempfile.TemporaryDirectory() as tmp:
        region = 'us-east-1' if args[0] == 'freetier' else REGION
        cmd = ['aws', '--region', region, '--no-cli-pager', '--output', 'json', *args]
        if data is not None:
            path = Path(tmp, 'request.json')
            path.write_text(json.dumps(data))
            cmd += ['--cli-input-json', 'file://' + str(path)]
        result = subprocess.run(cmd, capture_output=True, text=True)
        if result.returncode:
            if missing and missing in result.stderr:
                return None
            # Never echo CLI payloads or environment values.
            message = result.stderr.split('when calling')[0][:200]
            raise RuntimeError('AWS ' + ' '.join(args[:2]) + ' failed: ' + (message if 'An error occurred (' in message else 'CLI request failed'))
        return json.loads(result.stdout) if result.stdout.strip() else {}

plan = aws('freetier', 'get-account-plan-state')
if (plan['accountPlanType'], plan['accountPlanStatus']) != ('FREE', 'ACTIVE'):
    raise SystemExit('Deployment requires an active AWS Free plan.')
# Use Node env-file parsing without displaying credential values.
settings = json.loads(subprocess.check_output(['node', '--env-file=.env.server.local', '-p', 'JSON.stringify([process.env.GROQ_API_KEY,process.env.GROQ_FREE_PLAN_CONFIRMED])']))
if not settings[0] or settings[1] != 'true':
    raise SystemExit('Confirm the Groq Free account and configure its key first.')
public_demo = os.environ.get('MEETMIND_PUBLIC_DEMO') == 'true'
variables = {'GROQ_API_KEY': settings[0], 'GROQ_FREE_PLAN_CONFIRMED': 'true'}
if public_demo:
    variables['MEETMIND_PUBLIC_DEMO'] = 'true'
else:
    password_file = Path('.meetmind-testers.local')
    if not password_file.exists():
        with os.fdopen(os.open(password_file, os.O_WRONLY | os.O_EXCL | os.O_CREAT, 0o600), 'w') as out:
            out.write(secrets.token_urlsafe(32) + '\n')
    password = password_file.read_text().strip()
    if len(password) < 32:
        raise SystemExit('Tester password is too short.')
    variables['TESTER_CREDENTIAL_DIGEST'] = hashlib.sha256(('tester:' + password).encode()).hexdigest()
env = {'Variables': variables}
role = aws('iam', 'get-role', '--role-name', ROLE, missing='NoSuchEntity')
if not role:
    role = aws('iam', 'create-role', data={'RoleName': ROLE, 'AssumeRolePolicyDocument': json.dumps({'Version':'2012-10-17','Statement':[{'Effect':'Allow','Principal':{'Service':'lambda.amazonaws.com'},'Action':'sts:AssumeRole'}]})})
    time.sleep(12)
# The runtime role needs no AWS service permissions.
with tempfile.TemporaryDirectory() as tmp:
    archive = Path(tmp, 'release.zip')
    inputs = [Path('package.json'), *Path('dist').rglob('*'), *Path('server').glob('*.js'), *Path('server').glob('*.mjs'), *Path('src/intelligence').glob('*.js'), Path('node_modules/chrono-node/package.json'), *Path('node_modules/chrono-node/dist/esm').rglob('*')]
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as z:
        for path in inputs:
            if path.is_file() and not path.name.endswith(('.test.js','.map','.d.ts')):
                if path.is_symlink() or path.name.startswith('.') or settings[0].encode() in path.read_bytes():
                    raise ValueError('Unexpected private data in release files')
                z.write(path)
    existing = aws('lambda','get-function-configuration','--function-name',NAME,missing='ResourceNotFoundException')
    conf = {'FunctionName': NAME, 'Runtime':'nodejs24.x','Role':role['Role']['Arn'],'Handler':'server/lambda.handler','Timeout':145,'MemorySize':512,'Environment':env}
    if existing:
        if existing.get('Role') != conf['Role'] or existing.get('Handler') != conf['Handler']:
            raise SystemExit('Existing function has a different owner configuration.')
        aws('lambda','update-function-configuration',data=conf)
        aws('lambda','wait','function-updated-v2','--function-name',NAME)
        aws('lambda','update-function-code','--function-name',NAME,'--zip-file','fileb://' + str(archive))
        aws('lambda','wait','function-updated-v2','--function-name',NAME)
    else:
        aws('lambda','create-function','--zip-file','fileb://' + str(archive),data=conf)
        aws('lambda','wait','function-active-v2','--function-name',NAME)
    url = aws('lambda','get-function-url-config','--function-name',NAME,missing='ResourceNotFoundException') or aws('lambda','create-function-url-config','--function-name',NAME,'--auth-type','NONE','--invoke-mode','RESPONSE_STREAM')
    if url['InvokeMode'] != 'RESPONSE_STREAM':
        raise SystemExit('Unexpected function URL configuration.')
    for sid, action, condition in [('DemoURL','lambda:InvokeFunctionUrl',['--function-url-auth-type','NONE']),('DemoURLOnly','lambda:InvokeFunction',['--invoked-via-function-url'])]:
        aws('lambda','add-permission','--function-name',NAME,'--statement-id',sid,'--action',action,'--principal','*',*condition,missing='ResourceConflictException')
    print(url['FunctionUrl'])
