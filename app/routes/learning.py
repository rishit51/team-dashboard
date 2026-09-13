from fastapi import APIRouter, Body, Header

learning_router = APIRouter(prefix="/learning")


@learning_router.get("/url-params/{param:str}")
def route_param(param):

    return "Hello" + param


@learning_router.get("/query_params/")
def query_param(query_param):

    return "You typed in " + query_param


@learning_router.post("/body_params/")
def body_param(body_param=Body(embed=True)):

    return "You said " + body_param


@learning_router.get("/header_params")
def header_param(header=Header()):

    return "Param was set to " + header
