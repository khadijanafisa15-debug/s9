from enum import StrEnum
class State(StrEnum): COMPLETE='complete';FAILED='failed'
async def run_task(task,files,generator,verify,max_attempts=3):
    current=dict(files);logs=[];result={'ok':False,'errors':[]};edits={}
    for i in range(max_attempts):
        logs.append(f'generating attempt {i+1}');edits=await generator.generate(task,current,result.get('errors',[]));current.update(edits);logs.append('applied edits; verifying');result=await verify(current)
        if result.get('ok'):return {'state':State.COMPLETE,'edits':edits,'files':current,'logs':logs+['verification passed'],'verification':result}
        logs.append(str(result.get('errors',[])))
    return {'state':State.FAILED,'edits':{},'files':current,'logs':logs,'verification':result}
