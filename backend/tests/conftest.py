import os

# Tests always use an in-memory SQLite DB, never the database in backend/.env.
# Set before app modules are imported (config loads .env without overriding).
os.environ["DATABASE_URL"] = "sqlite://"
