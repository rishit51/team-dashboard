from fastapi import FastAPI
from fastapi.openapi.utils import get_openapi

from app.core.error_handlers import register_error_handlers
from app.routes.auth.authentication import auth_router
from app.routes.comments import comment_router
from app.routes.membership import membership_router
from app.routes.project import projects_router
from app.routes.sprint import sprint_router
from app.routes.task_activity_log import activity_router
from app.routes.tasks import task_router

app = FastAPI()

register_error_handlers(app)


def custom_openapi():
    if app.openapi_schema:
        return app.openapi_schema
    openapi_schema = get_openapi(
        title="FastAPI application",
        version="1.0.0",
        description="Token Authentication (fastapi-users, DB strategy)",
        routes=app.routes,
    )
    openapi_schema["components"]["securitySchemes"] = {
        "BearerAuth": {
            "type": "http",
            "scheme": "bearer",
            "description": "Opaque DB-backed token from fastapi-users (NOT a JWT — do not attempt client-side decode).",
        }
    }

    # Overwrite every operation-level security block that FastAPI auto-generated
    # (pointing at OAuth2PasswordBearer) so it points at the scheme we actually defined.
    for path, methods in openapi_schema["paths"].items():
        for method_name, operation in methods.items():
            if method_name not in ("get", "post", "put", "patch", "delete"):
                continue
            if "security" in operation:
                if path.startswith("/auth"):
                    operation["security"] = []
                else:
                    operation["security"] = [{"BearerAuth": []}]

    openapi_schema["security"] = [{"BearerAuth": []}]
    app.openapi_schema = openapi_schema
    return app.openapi_schema


app.openapi = custom_openapi


@app.get("/")
def home():

    return {"data": "Hello World!"}


app.include_router(auth_router)
# app.include_router(learning_router)
app.include_router(projects_router)
app.include_router(membership_router)
app.include_router(task_router)
app.include_router(activity_router)
app.include_router(sprint_router)
app.include_router(comment_router)
