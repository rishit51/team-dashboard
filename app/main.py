from fastapi import FastAPI

from app.routes.auth.authentication import auth_router
from app.routes.learning import learning_router
from app.routes.project import projects_router

app = FastAPI()


@app.get("/")
def home():

    return {"data": "Hello World!"}


app.include_router(auth_router)
app.include_router(learning_router)
app.include_router(projects_router)
