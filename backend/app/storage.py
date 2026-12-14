from io import BytesIO
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from PIL import Image
from pypdf import PdfReader

from .db import env, need

bucket = env("BUCKET")


def validate(data: bytes, mime: str, photo: bool = False) -> None:
    need(0 < len(data) <= 5242880, 413)
    try:
        if mime == "application/pdf" and not photo:
            if not (
                data.startswith(b"%PDF-")
                and 0 < len(PdfReader(BytesIO(data)).pages) <= 10
            ):
                raise ValueError
        else:
            im = Image.open(BytesIO(data))
            if (
                im.format not in ("JPEG", "PNG")
                or Image.MIME[im.format] != mime
                or im.width * im.height > 25000000
            ):
                raise ValueError
            im.verify()
    except Exception:
        need(False, 415)


def s3_client() -> Any:
    endpoint = env("S3_ENDPOINT")
    config = Config(s3={"addressing_style": "path"}) if endpoint else None
    return boto3.client("s3", endpoint_url=endpoint, config=config)


def store(data: bytes) -> str:
    key = uuid4().hex
    if bucket:
        s3_client().put_object(Bucket=bucket, Key=key, Body=data)
    else:
        folder = Path("private-files")
        folder.mkdir(exist_ok=True, mode=0o700)
        (folder / key).write_bytes(data)
    return key


def read(key: str) -> bytes:
    key = UUID(key).hex
    local_file = Path("private-files") / key
    if bucket:
        try:
            return s3_client().get_object(Bucket=bucket, Key=key)["Body"].read()
        except ClientError as exc:
            # Files created before enabling the bucket still have their local keys.
            if (
                exc.response.get("Error", {}).get("Code") not in {"NoSuchKey", "404"}
                or not local_file.is_file()
            ):
                raise
    return local_file.read_bytes()
