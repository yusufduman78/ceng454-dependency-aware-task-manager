from typing import Annotated

from fastapi import Depends, Request
from psycopg import Connection
from psycopg.rows import DictRow
from psycopg_pool import ConnectionPool


def get_pool(request: Request) -> ConnectionPool[Connection[DictRow]]:
    return request.app.state.db


DB = Annotated[ConnectionPool[Connection[DictRow]], Depends(get_pool)]
