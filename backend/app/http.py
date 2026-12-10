from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, HTTPException
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from .db import database

DB = Annotated[Session, Depends(database)]


def owned(db, model, user_id, record_id, *, lock=False):
    query = select(model).where(model.id == record_id, model.user_id == user_id)
    if lock:
        query = query.with_for_update()
    row = db.scalar(query)
    if row is None:
        raise HTTPException(404, "Record not found")
    return row


def utc_naive(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        raise HTTPException(422, "Date and time must include a UTC offset")
    return value.astimezone(UTC).replace(tzinfo=None)


def serialize(row, *hidden):
    excluded = {"user_id", *hidden}
    data = {}
    for column in inspect(type(row)).columns:
        if column.key in excluded:
            continue
        value = getattr(row, column.key)
        data[column.key] = value.replace(tzinfo=UTC) if isinstance(value, datetime) else value
    return data


def page(db, query, model, limit=50, offset=0):
    return db.scalars(query.order_by(model.created_at.desc(), model.id).limit(limit).offset(offset)).all()
