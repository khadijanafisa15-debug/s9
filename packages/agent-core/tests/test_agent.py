import pytest
from s9_agent import State,run_task
class G:
 async def generate(self,task,files,errors):return {'a.py':'ok'}
@pytest.mark.asyncio
async def test_state_machine_completes():
 async def verify(files):return {'ok':True,'errors':[]}
 r=await run_task('edit',{},G(),verify);assert r['state']==State.COMPLETE and r['files']['a.py']=='ok'