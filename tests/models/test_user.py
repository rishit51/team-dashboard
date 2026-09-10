from sqlalchemy import Boolean, DateTime, Integer, String


def test_model_structure_table_exists(db_inspector):
    assert db_inspector.has_table("user")


def test_model_structure_data_types(db_inspector):
    table = "user"
    columns = {column["name"]: column for column in db_inspector.get_columns(table)}

    assert isinstance(columns["id"]["type"], Integer)
    assert isinstance(columns["email"]["type"], String)
    assert isinstance(columns["hashed_password"]["type"], String)
    assert isinstance(columns["is_active"]["type"], Boolean)
    assert isinstance(columns["is_superuser"]["type"], Boolean)
    assert isinstance(columns["is_verified"]["type"], Boolean)
    assert isinstance(columns["created_at"]["type"], DateTime)
    assert isinstance(columns["updated_at"]["type"], DateTime)
