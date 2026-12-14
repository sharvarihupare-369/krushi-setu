"""Validated settings used by intake and scheme publication."""

from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from .workflow import stages

ShortText = Annotated[str, Field(min_length=1, max_length=100)]
Amount = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2)]
Area = Annotated[Decimal, Field(gt=0, max_digits=8, decimal_places=3)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Location(Input):
    district: ShortText
    taluka: ShortText


class LocationChange(Input):
    version: int = Field(gt=0)
    enabled: bool


class Preferences(Input):
    version: int = Field(gt=0)
    language: Literal["mr", "en"]
    reminders: bool


class PublishScheme(Input):
    base: ShortText | None = None
    version: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,59}$")
    scheme: ShortText
    source: HttpUrl
    days: int = Field(ge=1, le=365)
    max_area: Area
    cap: Amount
    small_rate: int = Field(ge=0, le=100)
    other_rate: int = Field(ge=0, le=100)
    pending_days: int = Field(ge=1, le=365)
    due_days: int = Field(ge=0, le=90)
    docs: list[Literal["7-12", "8-A", "identity", "electricity", "caste"]] = Field(
        min_length=1, max_length=5
    )
    questions: list[
        Literal["installed", "working", "matches", "water", "discrepancy"]
    ] = Field(min_length=1, max_length=5)
    labels: dict[str, dict[Literal["en", "mr"], ShortText]] = Field(
        default_factory=dict, max_length=len(stages)
    )


class Intake(Input):
    name: ShortText
    village: ShortText
    crop: ShortText
    survey: ShortText
    category: Literal["small", "other"]
    rule: ShortText
    land: Area
    area: Area
    cost: Amount
