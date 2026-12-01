import subprocess
from pathlib import Path
COMMANDS={'ruff':['ruff','check','.'],'eslint':['pnpm','exec','eslint','.'],'pytest':['python','-m','pytest'],'vitest':['pnpm','exec','vitest','run']}
def run_checks(root,checks,timeout=120):
    results=[]
    for name in checks:
        if name not in COMMANDS:results.append({'check':name,'ok':False,'returncode':-1,'stdout':'','stderr':'unsupported check','stacktrace':''});continue
        try:
            p=subprocess.run(COMMANDS[name],cwd=Path(root),capture_output=True,text=True,timeout=timeout);results.append({'check':name,'ok':p.returncode==0,'returncode':p.returncode,'stdout':p.stdout,'stderr':p.stderr,'stacktrace':p.stderr if p.returncode else ''})
        except Exception as e:results.append({'check':name,'ok':False,'returncode':-2,'stdout':'','stderr':str(e),'stacktrace':str(e)})
    return {'ok':all(x['ok'] for x in results),'results':results}
