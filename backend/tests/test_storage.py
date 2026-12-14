from pathlib import Path
from unittest.mock import Mock
from uuid import uuid4

from botocore.exceptions import ClientError
from pytest import MonkeyPatch, raises

from app import storage


def test_s3_compatible_endpoint_uses_path_style(monkeypatch: MonkeyPatch) -> None:
    client = Mock()
    client.get_object.return_value = {"Body": Mock(read=Mock(return_value=b"demo"))}
    factory = Mock(return_value=client)
    monkeypatch.setattr(storage.boto3, "client", factory)
    monkeypatch.setattr(storage, "bucket", "krushi-documents")
    monkeypatch.setenv("S3_ENDPOINT", "https://demo.invalid/storage/v1/s3")

    key = storage.store(b"demo")
    assert storage.read(key) == b"demo"
    assert factory.call_args.kwargs["config"].s3 == {"addressing_style": "path"}
    assert client.put_object.call_args.kwargs["Bucket"] == "krushi-documents"
    assert client.get_object.call_args.kwargs["Key"] == key


def test_legacy_file_fallback(tmp_path: Path, monkeypatch: MonkeyPatch) -> None:
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(storage, "bucket", "krushi-documents")
    key = uuid4().hex
    folder = tmp_path / "private-files"
    folder.mkdir()
    (folder / key).write_bytes(b"synthetic local file")
    client = Mock()
    monkeypatch.setattr(storage, "s3_client", lambda: client)
    client.get_object.side_effect = ClientError(
        {"Error": {"Code": "NoSuchKey"}}, "GetObject"
    )
    assert storage.read(key) == b"synthetic local file"
    client.get_object.side_effect = ClientError(
        {"Error": {"Code": "AccessDenied"}}, "GetObject"
    )
    with raises(ClientError):
        storage.read(key)
