from fastapi import FastAPI
from pydantic import BaseModel
app=FastAPI(title='S9 Agent Core')
class Task(BaseModel): task:str;files:dict[str,str]={}
@app.get('/health')
def health():return {'status':'ok'}
@app.post('/tasks')
async def create_task(body:Task):return {'state':'failed','edits':{},'files':body.files,'logs':['No model provider configured. Connect OpenAI or Anthropic adapter to enable generation.']}
