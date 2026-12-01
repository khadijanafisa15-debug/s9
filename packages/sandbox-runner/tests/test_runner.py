from s9_sandbox import run_checks
def test_unknown_check_is_structured():
 r=run_checks('.', ['bogus']);assert not r['ok'] and r['results'][0]['returncode']==-1