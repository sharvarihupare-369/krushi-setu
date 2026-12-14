from io import BytesIO
from pathlib import Path
from uuid import UUID, uuid4

import boto3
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


def store(data: bytes) -> str:
    key = uuid4().hex
    if bucket:
        boto3.client("s3", endpoint_url=env("S3_ENDPOINT")).put_object(
            Bucket=bucket, Key=key, Body=data
        )
    else:
        folder = Path("private-files")
        folder.mkdir(exist_ok=True, mode=0o700)
        (folder / key).write_bytes(data)
    return key


def read(key: str) -> bytes:
    key = UUID(key).hex
    if bucket:
        return (
            boto3.client("s3", endpoint_url=env("S3_ENDPOINT"))
            .get_object(Bucket=bucket, Key=key)["Body"]
            .read()
        )
    return (Path("private-files") / key).read_bytes()
