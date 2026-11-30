"""Request and response bodies."""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator

Status = Literal["todo", "in_progress", "done"]
Priority = Literal["low", "medium", "high", "critical"]
Role = Literal["regular", "admin"]


def _strip(value: str) -> str:
    return value.strip() if isinstance(value, str) else value


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=40)
    password: str = Field(min_length=1, max_length=200)


class RegisterIn(BaseModel):
    username: str = Field(pattern=r"^[A-Za-z0-9_.]{3,40}$")
    full_name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=6, max_length=200)

    _s = field_validator("full_name", mode="before")(_strip)

    @field_validator("username")
    @classmethod
    def _lower(cls, v: str) -> str:
        return v.lower()


class PasswordChangeIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=6, max_length=200)


class OwnerTransferIn(BaseModel):
    user_id: int


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=5000)

    _s = field_validator("name", mode="before")(_strip)


class ProjectPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=5000)

    _s = field_validator("name", mode="before")(_strip)


class MemberIn(BaseModel):
    username: str = Field(min_length=1, max_length=40)


class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=10000)
    priority: Priority = "medium"
    assignee_id: int | None = None
    deadline: date | None = None
    estimated_days: int = Field(default=1, ge=1, le=365)
    depends_on: list[int] = Field(default_factory=list, max_length=50)

    _s = field_validator("title", mode="before")(_strip)


class TaskPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=10000)
    status: Status | None = None
    priority: Priority | None = None
    assignee_id: int | None = None
    deadline: date | None = None
    estimated_days: int | None = Field(default=None, ge=1, le=365)

    _s = field_validator("title", mode="before")(_strip)


class DependencyIn(BaseModel):
    depends_on_task_id: int


class RoleIn(BaseModel):
    role: Role
