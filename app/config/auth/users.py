from fastapi_users import FastAPIUsers

from app.config.auth.backend import auth_backend
from app.config.auth.user_manager import get_user_manager
from app.db.users import User

fastapi_users = FastAPIUsers[User, int](get_user_manager, [auth_backend])
current_user = fastapi_users.current_user(active=True)
